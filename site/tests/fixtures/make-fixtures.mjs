#!/usr/bin/env node
// Regenerates the small test files in this folder. The outputs are committed,
// so the audit never needs to run this; it is kept so anyone can see exactly
// how each fixture was made.
//
//   node site/tests/fixtures/make-fixtures.mjs
//
// photo-gps.jpg carries real EXIF: camera make/model, a capture date and GPS
// coordinates (51.5007 N, 0.1246 W). The audit checks that none of it survives
// an export.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const requireRoot = createRequire(path.resolve(here, '../../../package.json'));
const requireSite = createRequire(path.resolve(here, '../../package.json'));
const { PDFDocument, StandardFonts, rgb } = requireRoot('pdf-lib');
const { chromium } = requireSite('@playwright/test');

async function makePdf(name, label, pages) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pages; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`${label} - page ${i} of ${pages}`, { x: 60, y: 760, size: 28, font, color: rgb(0.1, 0.1, 0.4) });
    page.drawText('The quick brown fox jumps over the lazy dog.', { x: 60, y: 700, size: 16, font });
    page.drawRectangle({ x: 60, y: 300, width: 300, height: 300, color: rgb(0.2 + i * 0.1, 0.5, 0.7) });
  }
  doc.setTitle(label);
  fs.writeFileSync(path.join(here, name), await doc.save({ useObjectStreams: false }));
}

// ---- minimal EXIF (TIFF, little-endian) writer with IFD0 + GPS IFD
function exifSegment() {
  const entries0 = [];
  const entriesGps = [];
  const data = []; // [offsetPlaceholderIndex, Buffer]
  const ascii = (s) => Buffer.from(`${s}\0`, 'latin1');
  const rational = (pairs) => {
    const b = Buffer.alloc(pairs.length * 8);
    pairs.forEach(([n, d], i) => {
      b.writeUInt32LE(n, i * 8);
      b.writeUInt32LE(d, i * 8 + 4);
    });
    return b;
  };
  // tag, type, count, value(Buffer)  type: 2 ASCII, 3 SHORT, 4 LONG, 5 RATIONAL
  entries0.push([0x010f, 2, ascii('FixtureCam'), 'Make']);
  entries0.push([0x0110, 2, ascii('Privacy Test 1'), 'Model']);
  entries0.push([0x0132, 2, ascii('2024:05:01 12:34:56'), 'DateTime']);
  entries0.push([0x8825, 4, null, 'GPSInfo']); // pointer, filled below
  entriesGps.push([0x0000, 1, Buffer.from([2, 3, 0, 0]), 'GPSVersionID']);
  entriesGps.push([0x0001, 2, ascii('N'), 'GPSLatitudeRef']);
  entriesGps.push([0x0002, 5, rational([[51, 1], [30, 1], [26, 1]]), 'GPSLatitude']);
  entriesGps.push([0x0003, 2, ascii('W'), 'GPSLongitudeRef']);
  entriesGps.push([0x0004, 5, rational([[0, 1], [7, 1], [28, 1]]), 'GPSLongitude']);

  const typeSize = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8 };
  const ifdSize = (n) => 2 + n * 12 + 4;
  const ifd0Offset = 8;
  const gpsOffset = ifd0Offset + ifdSize(entries0.length);
  let dataOffset = gpsOffset + ifdSize(entriesGps.length);

  const writeIfd = (entries, extra) => {
    const buf = Buffer.alloc(ifdSize(entries.length));
    buf.writeUInt16LE(entries.length, 0);
    entries.forEach(([tag, type, value], i) => {
      const at = 2 + i * 12;
      buf.writeUInt16LE(tag, at);
      buf.writeUInt16LE(type, at + 2);
      if (tag === 0x8825) {
        buf.writeUInt32LE(1, at + 4);
        buf.writeUInt32LE(gpsOffset, at + 8);
        return;
      }
      const count = type === 2 || type === 1 ? value.length : value.length / typeSize[type];
      buf.writeUInt32LE(count, at + 4);
      if (value.length <= 4) {
        value.copy(buf, at + 8);
      } else {
        buf.writeUInt32LE(dataOffset, at + 8);
        extra.push(value);
        dataOffset += value.length;
      }
    });
    buf.writeUInt32LE(0, buf.length - 4);
    return buf;
  };
  const extras = [];
  const ifd0 = writeIfd(entries0, extras);
  const gps = writeIfd(entriesGps, extras);
  const tiffHeader = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
  const tiff = Buffer.concat([tiffHeader, ifd0, gps, ...extras]);
  void data;
  const payload = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const seg = Buffer.alloc(4);
  seg.writeUInt16BE(0xffe1, 0);
  seg.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([seg, payload]);
}

function insertExif(jpeg) {
  // after SOI (FFD8), drop an existing APP0/APP1 is unnecessary: insert APP1
  return Buffer.concat([jpeg.subarray(0, 2), exifSegment(), jpeg.subarray(2)]);
}

async function makeImages() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const render = (w, h, hue, label, type, quality) =>
    page.evaluate(
      async ({ w, h, hue, label, type, quality }) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d');
        const grad = g.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, `hsl(${hue},70%,55%)`);
        grad.addColorStop(1, `hsl(${(hue + 120) % 360},70%,35%)`);
        g.fillStyle = grad;
        g.fillRect(0, 0, w, h);
        for (let i = 0; i < 40; i++) {
          g.fillStyle = `hsla(${(hue + i * 9) % 360},80%,60%,0.5)`;
          g.beginPath();
          g.arc((i * 97) % w, (i * 53) % h, 10 + (i % 7) * 6, 0, Math.PI * 2);
          g.fill();
        }
        g.fillStyle = '#fff';
        g.font = `bold ${Math.round(h / 8)}px sans-serif`;
        g.fillText(label, w * 0.08, h * 0.55);
        const blob = await new Promise((r) => c.toBlob(r, type, quality));
        return Array.from(new Uint8Array(await blob.arrayBuffer()));
      },
      { w, h, hue, label, type, quality }
    );
  const save = (name, bytes) => fs.writeFileSync(path.join(here, name), Buffer.from(bytes));
  save('sample.png', await render(640, 480, 200, 'PNG sample', 'image/png'));
  save('sample.jpg', await render(800, 600, 20, 'JPG sample', 'image/jpeg', 0.92));
  save('batch-1.jpg', await render(400, 300, 90, 'Batch 1', 'image/jpeg', 0.9));
  save('batch-2.jpg', await render(300, 400, 150, 'Batch 2', 'image/jpeg', 0.9));
  save('batch-3.png', await render(320, 240, 300, 'Batch 3', 'image/png'));
  const photo = Buffer.from(await render(1024, 768, 40, 'GPS photo', 'image/jpeg', 0.9));
  fs.writeFileSync(path.join(here, 'photo-gps.jpg'), insertExif(photo));
  await browser.close();
}

await makePdf('doc-a.pdf', 'Document A', 2);
await makePdf('doc-b.pdf', 'Document B', 3);
await makeImages();
console.log('fixtures written to', here);
