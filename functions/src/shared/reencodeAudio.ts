import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import { isConstantBitrateMp3 } from './mp3Frames.js';

/**
 * The only demuxers ffmpeg may use: those for the formats uploads are accepted in
 * (`isAcceptedAudio`), `mov` being the one that reads M4A. Uploads are hostile input, and
 * this keeps ffmpeg's many other parsers out of reach whatever the file claims to be.
 */
const INPUT_FORMATS = 'mp3,wav,ogg,flac,mov';
const BITRATE = '128k';
const SAMPLE_RATE = 44100;
const TIMEOUT_MS = 120_000;
const STDERR_LIMIT = 4096;

/** ffmpeg could not read the file: it is corrupt, or not audio in an accepted format. */
export class UnreadableAudio extends Error {}

interface ReencodeOptions {
  /** Encodes at most this many seconds, bounding the work a file can cause whatever it says. */
  maxSeconds?: number;
}

/**
 * Re-encodes an upload as a constant-bitrate MP3, the one format every browser seeks in
 * exactly. A variable-bitrate MP3 makes browsers estimate both its length and where a seek
 * lands from its bitrate: without a Xing header an upload showed 2:34 of its 3:49, and a seek
 * to 2:00 played 2:58, so the transcript highlight no longer matched the audio. The encoder's
 * LAME tag lets browsers skip its start-up delay, so the transcript's times still line up.
 */
async function reencodeToConstantBitrateMp3(
  input: Buffer,
  { maxSeconds }: ReencodeOptions = {}
): Promise<Buffer> {
  if (!ffmpegPath) throw new Error('ffmpeg is not available on this platform');
  const dir = await mkdtemp(join(tmpdir(), 'reencode-'));
  try {
    const inputPath = join(dir, 'input');
    const outputPath = join(dir, 'output.mp3');
    await writeFile(inputPath, input);
    // prettier-ignore
    const args = [
      '-hide_banner', '-nostdin', '-loglevel', 'error',
      '-protocol_whitelist', 'file',
      '-format_whitelist', INPUT_FORMATS,
      '-i', inputPath,
      ...(maxSeconds === undefined ? [] : ['-t', String(maxSeconds)]),
      '-map', '0:a:0',
      '-map_metadata', '-1',
      '-af', `aresample=${SAMPLE_RATE},aformat=channel_layouts=mono|stereo`,
      '-c:a', 'libmp3lame', '-b:a', BITRATE,
      '-f', 'mp3', outputPath,
    ];
    await runFfmpeg(ffmpegPath, args);
    const output = await readFile(outputPath).catch(() => null);
    if (!output?.length) throw new UnreadableAudio('ffmpeg produced no audio');
    return output;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * The upload as browsers can play it exactly: unchanged when it is already a constant-bitrate
 * MP3, as re-encoding it again would only lose quality, and re-encoded otherwise.
 */
export async function toPlayableMp3(
  input: Buffer,
  options: ReencodeOptions = {}
): Promise<{ audio: Buffer; reencoded: boolean }> {
  if (isConstantBitrateMp3(input)) return { audio: input, reencoded: false };
  return { audio: await reencodeToConstantBitrateMp3(input, options), reencoded: true };
}

function runFfmpeg(binary: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.length < STDERR_LIMIT) stderr += chunk.toString();
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);
    // A failure to start or a timeout may be transient, so they reject with a plain Error
    // (the task is retried); ffmpeg giving up on the file is final.
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) reject(new Error(`ffmpeg timed out after ${TIMEOUT_MS} ms`));
      else if (code === 0) resolve();
      else reject(new UnreadableAudio(`ffmpeg exited with ${code}: ${stderr.trim()}`));
    });
  });
}
