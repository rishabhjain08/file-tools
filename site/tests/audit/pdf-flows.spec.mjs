// Real PDF jobs, run through the built site with every outside request
// forbidden. Each test checks the downloaded result, not just that a
// download happened.
import { test, expect } from './guard.mjs';
import { download, fixture, imageInfo, pdfPageCount, zipEntries } from './helpers.mjs';

test.describe.configure({ mode: 'parallel' });

async function start(page, audit, route, files) {
  await audit.open(page, route);
  await page.setInputFiles('#file-input', files.map(fixture));
  await expect(page.locator('#process-btn')).toBeVisible();
}

test('merge two PDFs', async ({ page, audit }) => {
  await start(page, audit, 'merge-pdf', ['doc-a.pdf', 'doc-b.pdf']);
  // Wait until both files are read (their page counts are shown).
  await expect(page.getByText('Total: 2')).toBeVisible();
  await expect(page.getByText('Total: 3')).toBeVisible();
  const out = await download(page, () => page.click('#process-btn'));
  expect(out.name).toMatch(/\.pdf$/);
  expect(await pdfPageCount(out.bytes)).toBe(2 + 3);
});

test('split a PDF by page range', async ({ page, audit }) => {
  await start(page, audit, 'split-pdf', ['doc-b.pdf']);
  await page.fill('#page-range', '1-2');
  const out = await download(page, () => page.click('#process-btn'));
  if (out.name.endsWith('.zip')) {
    const entries = await zipEntries(out.bytes);
    const pages = await Promise.all(entries.map((e) => pdfPageCount(e.bytes)));
    expect(pages.reduce((a, b) => a + b, 0)).toBe(2);
  } else {
    expect(await pdfPageCount(out.bytes)).toBe(2);
  }
});

test('compress a PDF', async ({ page, audit }) => {
  await start(page, audit, 'compress-pdf', ['doc-a.pdf']);
  const out = await download(page, () => page.click('#process-btn'), 180_000);
  expect(await pdfPageCount(out.bytes)).toBe(2);
});

test('PDF to JPG', async ({ page, audit }) => {
  await start(page, audit, 'pdf-to-jpg', ['doc-a.pdf']);
  const out = await download(page, () => page.click('#process-btn'));
  const images = out.name.endsWith('.zip') ? (await zipEntries(out.bytes)).map((e) => e.bytes) : [out.bytes];
  expect(images.length).toBeGreaterThanOrEqual(1);
  for (const img of images) expect(imageInfo(img).type).toBe('jpeg');
});

test('images to PDF', async ({ page, audit }) => {
  await start(page, audit, 'image-to-pdf', ['sample.jpg', 'sample.png']);
  const out = await download(page, () => page.click('#process-btn'));
  expect(await pdfPageCount(out.bytes)).toBe(2);
});

test('HEIC photo to PDF (local HEIC decoder, no eval)', async ({ page, audit }) => {
  await start(page, audit, 'heic-to-pdf', ['sample.heic']);
  const out = await download(page, () => page.click('#process-btn'));
  expect(await pdfPageCount(out.bytes)).toBe(1);
});

test('OCR in English and Hindi with bundled language data', async ({ page, audit }) => {
  test.setTimeout(360_000);
  await start(page, audit, 'ocr-pdf', ['doc-a.pdf']);
  const langs = await page.locator('#lang-list input').evaluateAll((n) => n.map((x) => x.value));
  expect(langs.sort()).toEqual(['eng', 'hin']);
  await page.locator('#lang-list input[value="eng"]').check();
  await page.locator('#lang-list input[value="hin"]').check();
  await page.click('#process-btn');
  await page.locator('#download-searchable-pdf').waitFor({ state: 'visible', timeout: 300_000 });
  const text = await page.locator('#ocr-text-output').inputValue();
  expect(text).toMatch(/quick brown fox/i);
  const out = await download(page, () => page.click('#download-searchable-pdf'));
  expect(await pdfPageCount(out.bytes)).toBe(2);
});

test('PDF to Word (PyMuPDF engine, self-hosted)', async ({ page, audit }) => {
  test.setTimeout(300_000);
  await start(page, audit, 'pdf-to-word', ['doc-a.pdf']);
  const out = await download(page, () => page.click('#process-btn'), 240_000);
  expect(out.name).toMatch(/\.docx$/);
  const names = (await zipEntries(out.bytes)).map((e) => e.name);
  expect(names).toContain('word/document.xml');
});

test('PDF to PDF/A (Ghostscript engine, self-hosted)', async ({ page, audit }) => {
  test.setTimeout(300_000);
  await start(page, audit, 'pdf-to-pdfa', ['doc-a.pdf']);
  const out = await download(page, () => page.click('#process-btn'), 240_000);
  expect(await pdfPageCount(out.bytes)).toBe(2);
  expect(out.bytes.toString('latin1')).toMatch(/pdfaid:part/);
});
