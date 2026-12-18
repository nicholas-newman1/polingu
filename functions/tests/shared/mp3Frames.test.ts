import { describe, expect, test } from 'vitest';
import { isConstantBitrateMp3 } from '../../src/shared/mp3Frames.js';
import { makeMp3, makeWav } from '../support/media.js';

const frames = (count: number, kbps = 128) => Array<number>(count).fill(kbps);

describe('isConstantBitrateMp3', () => {
  test('an MP3 whose frames all share one bitrate is constant', () => {
    expect(isConstantBitrateMp3(makeMp3(frames(100)))).toBe(true);
  });

  test('one frame at another bitrate makes it variable', () => {
    expect(isConstantBitrateMp3(makeMp3([...frames(50), 160, ...frames(49)]))).toBe(false);
  });

  test('ID3 tags at the start or end do not count as audio', () => {
    const tagged = Buffer.concat([
      makeMp3(frames(100), { id3: true }),
      Buffer.from('TAG' + ' '.repeat(125)),
    ]);
    expect(isConstantBitrateMp3(tagged)).toBe(true);
  });

  test('a Xing or Info header frame is not audio, whatever its bitrate', () => {
    expect(isConstantBitrateMp3(makeMp3(frames(100), { infoFrame: true, infoKbps: 64 }))).toBe(
      true
    );
  });

  test('a variable-bitrate MP3 with a Xing header is still variable', () => {
    expect(
      isConstantBitrateMp3(makeMp3([...frames(50), ...frames(50, 96)], { infoFrame: true }))
    ).toBe(false);
  });

  test('a last frame cut short still counts as constant', () => {
    const mp3 = makeMp3(frames(100));
    expect(isConstantBitrateMp3(mp3.subarray(0, mp3.length - 100))).toBe(true);
  });

  test('anything but frames after the audio makes it not constant', () => {
    const mp3 = Buffer.concat([makeMp3(frames(100)), Buffer.from('trailing garbage bytes')]);
    expect(isConstantBitrateMp3(mp3)).toBe(false);
  });

  test('a few frames are too few to tell', () => {
    expect(isConstantBitrateMp3(makeMp3(frames(10)))).toBe(false);
  });

  test('files that are not MP3 are not constant-bitrate MP3s', () => {
    expect(isConstantBitrateMp3(makeWav(5))).toBe(false);
    expect(isConstantBitrateMp3(Buffer.alloc(0))).toBe(false);
    expect(isConstantBitrateMp3(Buffer.from('definitely not audio'))).toBe(false);
  });

  test('an ID3 tag claiming to run past the end of the file is handled', () => {
    const tag = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0x7f, 0x7f, 0x7f, 0x7f]);
    expect(isConstantBitrateMp3(tag)).toBe(false);
  });
});
