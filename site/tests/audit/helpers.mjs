// Small, dependency-light readers used to check what the tools produced:
// image size and format, JPEG metadata blocks, PDF page counts, ZIP entries.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { FIXTURES } from './guard.mjs';

// pdf-lib and jszip are BentoPDF dependencies, installed in the repo root.
const rootRequire = createRequire(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../package.json')
);
const { PDFDocument } = rootRequire('pdf-lib');
const JSZip = rootRequire('jszip');

export const fixture = (name) => path.join(FIXTURES, name);

/** Runs `action`, waits for the download it triggers, returns its bytes. */
export async function download(page, action, timeout = 120_000) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout }), action()]);
  const file = await dl.path();
  return { name: dl.suggestedFilename(), bytes: fs.readFileSync(file) };
}

/** Format and pixel size of a PNG, JPEG or WebP file. */
export function imageInfo(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { type: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    for (const seg of jpegSegments(buf)) {
      if (seg.marker >= 0xc0 && seg.marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(seg.marker)) {
        return { type: 'jpeg', height: buf.readUInt16BE(seg.start + 3), width: buf.readUInt16BE(seg.start + 5) };
      }
    }
    throw new Error('JPEG without a frame header');
  }
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      return { type: 'webp', width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
    }
    if (chunk === 'VP8L') {
      const b = buf.readUInt32LE(21);
      return { type: 'webp', width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
    }
    if (chunk === 'VP8 ') {
      return { type: 'webp', width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
    }
  }
  throw new Error(`Unknown image format (${buf.subarray(0, 12).toString('hex')})`);
}

/** JPEG marker segments before the image data: { marker, start, length }. */
export function jpegSegments(buf) {
  const out = [];
  let i = 2;
  while (i < buf.length - 4) {
    if (buf[i] !== 0xff) throw new Error(`Bad JPEG marker at ${i}`);
    const marker = buf[i + 1];
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    const length = buf.readUInt16BE(i + 2);
    out.push({ marker, start: i + 2, length });
    if (marker === 0xda) break; // start of scan: image data follows
    i += 2 + length;
  }
  return out;
}

/** Everything a file could carry about where and when a photo was taken. */
export function metadataFound(buf) {
  const found = [];
  const { type } = imageInfo(buf);
  if (type === 'jpeg') {
    for (const seg of jpegSegments(buf)) {
      const body = buf.subarray(seg.start + 2, seg.start + seg.length);
      if (seg.marker === 0xe1 && body.toString('latin1').startsWith('Exif')) found.push('EXIF block');
      // An XMP segment starts with its namespace identifier (Adobe XMP spec, part 3).
      if (seg.marker === 0xe1 && body.toString('latin1').startsWith('http://ns.adobe.com/xap/1.0/\0')) found.push('XMP block');
      if (seg.marker === 0xed) found.push('IPTC block');
    }
  }
  if (type === 'png' && /eXIf|tEXt|iTXt|zTXt/.test(buf.toString('latin1'))) found.push('PNG text/EXIF chunk');
  if (type === 'webp' && /EXIF|XMP /.test(buf.toString('latin1', 0, 64))) found.push('WebP EXIF/XMP chunk');
  // Belt and braces: the fixture's own camera strings must not survive anywhere.
  for (const marker of ['FixtureCam', 'Privacy Test 1', '2024:05:01']) {
    if (buf.includes(Buffer.from(marker, 'latin1'))) found.push(`text "${marker}"`);
  }
  return found;
}

export async function pdfPageCount(buf) {
  const doc = await PDFDocument.load(buf, { ignoreEncryption: true });
  return doc.getPageCount();
}

export async function zipEntries(buf) {
  const zip = await JSZip.loadAsync(buf);
  const files = Object.values(zip.files).filter((f) => !f.dir);
  return Promise.all(files.map(async (f) => ({ name: f.name, bytes: Buffer.from(await f.async('uint8array')) })));
}
