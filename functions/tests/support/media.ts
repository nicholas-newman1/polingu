/**
 * Tiny but valid media files, so tests can run the real pdfjs-dist and
 * music-metadata parsers instead of mocking them.
 */

/** A minimal PDF with `pages` blank pages and the given document info (Title, Author, ...). */
export function makePdf({
  pages = 1,
  info = {},
}: { pages?: number; info?: Record<string, string> } = {}): Buffer {
  const kids = Array.from({ length: pages }, (_, i) => `${4 + i} 0 R`).join(' ');
  const infoEntries = Object.entries(info)
    .map(([key, value]) => `/${key} (${value})`)
    .join(' ');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`,
    `<< ${infoEntries} >>`,
    ...Array.from(
      { length: pages },
      () => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>'
    ),
  ];

  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>\n`;
  out += `startxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A silent mono 8-bit PCM WAV file lasting `seconds` (at a 1 kHz sample rate to stay small). */
export function makeWav(seconds: number): Buffer {
  const sampleRate = 1000;
  const dataSize = Math.round(seconds * sampleRate);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // fmt chunk size
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate, 28); // byte rate
  header.writeUInt16LE(1, 32); // block align
  header.writeUInt16LE(8, 34); // bits per sample
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, Buffer.alloc(dataSize, 128)]);
}

const MPEG1_KBPS = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];

/**
 * An MPEG-1 Layer III stream at 44.1 kHz, mono, one silent frame per entry of `kbps` (each
 * 26 ms long), so a constant or variable bitrate can be laid out frame by frame. `infoFrame`
 * puts a Xing header frame first, as encoders do; `id3` an empty ID3v2 tag before that.
 */
export function makeMp3(
  kbps: number[],
  {
    id3 = false,
    infoFrame = false,
    infoKbps = kbps[0],
  }: { id3?: boolean; infoFrame?: boolean; infoKbps?: number } = {}
): Buffer {
  const frame = (rate: number) => {
    const index = MPEG1_KBPS.indexOf(rate);
    if (index <= 0) throw new Error(`No MPEG-1 bitrate of ${rate} kbps`);
    const data = Buffer.alloc(Math.floor((144 * rate * 1000) / 44100));
    data.set([0xff, 0xfb, index << 4, 0xc0]);
    return data;
  };
  const parts = kbps.map(frame);
  if (infoFrame) {
    const info = frame(infoKbps);
    info.write('Xing', 4 + 17, 'ascii');
    parts.unshift(info);
  }
  if (id3) {
    const tag = Buffer.alloc(10 + 20);
    tag.write('ID3', 0, 'ascii');
    tag.set([4, 0, 0, 0, 0, 0, 20], 3);
    parts.unshift(tag);
  }
  return Buffer.concat(parts);
}
