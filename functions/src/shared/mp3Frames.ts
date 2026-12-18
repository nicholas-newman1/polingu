/**
 * Reads an MP3's frame headers to tell whether every audio frame has the same bitrate. Browsers
 * work out an MP3's length and where a seek lands from its bitrate, which is exact only when that
 * never changes (see reencodeAudio.ts). The file is untrusted: every read is bounds-checked, and
 * anything unexpected counts as "not constant", which only means it gets re-encoded.
 */

const MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000], // MPEG-2.5
};
/** Fewer frames than this (about a second) is too little to call anything constant. */
const MIN_FRAMES = 40;

interface FrameHeader {
  /** Version bits, layer, bitrate and sample rate: equal for every frame of a constant stream. */
  format: number;
  length: number;
}

/** The Layer III frame header at `offset`, or null when there is none. */
function readFrameHeader(data: Uint8Array, offset: number): FrameHeader | null {
  if (offset + 4 > data.length) return null;
  const [b0, b1, b2] = [data[offset], data[offset + 1], data[offset + 2]];
  if (b0 !== 0xff || (b1 & 0xe0) !== 0xe0) return null;
  const version = (b1 >> 3) & 3;
  const layer = (b1 >> 1) & 3;
  const bitrateIndex = b2 >> 4;
  const sampleRateIndex = (b2 >> 2) & 3;
  // Layer III only; reserved version, free-format and invalid bitrates, reserved sample rate.
  if (version === 1 || layer !== 1) return null;
  if (bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) return null;
  const kbps = (version === 3 ? MPEG1_BITRATES : MPEG2_BITRATES)[bitrateIndex];
  const sampleRate = SAMPLE_RATES[version][sampleRateIndex];
  const padding = (b2 >> 1) & 1;
  const samplesPerByte = version === 3 ? 144 : 72;
  return {
    format: (version << 8) | (bitrateIndex << 4) | sampleRateIndex,
    length: Math.floor((samplesPerByte * kbps * 1000) / sampleRate) + padding,
  };
}

/** Bytes taken by ID3v2 tags at the start of the file. */
function id3v2Length(data: Uint8Array): number {
  let offset = 0;
  while (
    offset + 10 <= data.length &&
    data[offset] === 0x49 && // I
    data[offset + 1] === 0x44 && // D
    data[offset + 2] === 0x33 // 3
  ) {
    const size =
      ((data[offset + 6] & 0x7f) << 21) |
      ((data[offset + 7] & 0x7f) << 14) |
      ((data[offset + 8] & 0x7f) << 7) |
      (data[offset + 9] & 0x7f);
    const hasFooter = (data[offset + 5] & 0x10) !== 0;
    offset += 10 + size + (hasFooter ? 10 : 0);
  }
  return offset;
}

const ascii = (data: Uint8Array, offset: number, text: string) =>
  offset + text.length <= data.length &&
  [...text].every((char, i) => data[offset + i] === char.charCodeAt(0));

/** Whether a frame is a Xing, Info or VBRI header rather than audio. */
function isInfoFrame(data: Uint8Array, offset: number, length: number): boolean {
  const end = Math.min(offset + length, offset + 64);
  for (let i = offset + 4; i < end; i++) {
    if (ascii(data, i, 'Xing') || ascii(data, i, 'Info') || ascii(data, i, 'VBRI')) return true;
  }
  return false;
}

/** Whether what follows the last frame is a tag (ID3v1, APEv2, Lyrics3) or nothing. */
function isTrailer(data: Uint8Array, offset: number): boolean {
  return (
    data.length - offset < 4 ||
    ascii(data, offset, 'TAG') ||
    ascii(data, offset, 'APETAGEX') ||
    ascii(data, offset, 'LYRICS')
  );
}

/**
 * Whether `data` is an MP3 (Layer III) whose audio frames all share one bitrate and sample rate,
 * running back to back from the start (after ID3v2 tags) to the end (before trailing tags).
 */
export function isConstantBitrateMp3(data: Uint8Array): boolean {
  let offset = id3v2Length(data);
  let format: number | null = null;
  let frames = 0;
  let first = true;
  while (offset < data.length) {
    const header = readFrameHeader(data, offset);
    if (!header) return isTrailer(data, offset) && frames >= MIN_FRAMES;
    // A last frame cut short, as when a file was trimmed, still plays.
    if (offset + header.length > data.length) break;
    const skip = first && isInfoFrame(data, offset, header.length);
    first = false;
    if (!skip) {
      if (format === null) format = header.format;
      else if (header.format !== format) return false;
      frames++;
    }
    offset += header.length;
  }
  return frames >= MIN_FRAMES;
}
