// Real image jobs through the built image tools, with every outside request
// forbidden. Checks the pixels and bytes of what the user downloads.
import fs from 'node:fs';
import { test, expect } from './guard.mjs';
import { download, fixture, imageInfo, metadataFound, zipEntries } from './helpers.mjs';

test.describe.configure({ mode: 'parallel' });

async function start(page, audit, route, files) {
  await audit.open(page, route);
  await page.setInputFiles('#file-input', files.map(fixture));
  await expect(page.locator('#process-btn')).toBeVisible();
  // The one-line notice that photo details are removed.
  await expect(page.locator('#privacy-note')).toContainText('location (GPS)');
}

const run = (page) => download(page, () => page.click('#process-btn'));

test('the GPS fixture really carries GPS and camera details', () => {
  // Guards the test below against a fixture that has nothing to remove.
  const found = metadataFound(fs.readFileSync(fixture('photo-gps.jpg')));
  expect(found).toContain('EXIF block');
  expect(found).toContain('text "FixtureCam"');
});

test('resize a JPG to an exact width, keeping its shape', async ({ page, audit }) => {
  await start(page, audit, 'resize-image', ['sample.jpg']); // 800 × 600
  await page.fill('#width', '400');
  const out = await run(page);
  expect(imageInfo(out.bytes)).toEqual({ type: 'jpeg', width: 400, height: 300 });
  await expect(page.locator('[data-result]')).toContainText('400 × 300 px');
});

test('resize a PNG to exact pixels without keeping the shape', async ({ page, audit }) => {
  await start(page, audit, 'resize-image', ['sample.png']); // 640 × 480
  await page.locator('#keep-aspect').uncheck();
  await page.fill('#width', '300');
  await page.fill('#height', '300');
  const out = await run(page);
  expect(imageInfo(out.bytes)).toEqual({ type: 'png', width: 300, height: 300 });
});

test('resize a PNG by percentage', async ({ page, audit }) => {
  await start(page, audit, 'resize-image', ['sample.png']); // 640 × 480
  await page.locator('#mode-percent').check();
  await page.fill('#percent', '25');
  const out = await run(page);
  expect(imageInfo(out.bytes)).toEqual({ type: 'png', width: 160, height: 120 });
});

test('resize a JPG by percentage', async ({ page, audit }) => {
  await start(page, audit, 'resize-image', ['sample.jpg']); // 800 × 600
  await page.locator('#mode-percent').check();
  await page.fill('#percent', '50');
  const out = await run(page);
  expect(imageInfo(out.bytes)).toEqual({ type: 'jpeg', width: 400, height: 300 });
});

test('resize a photo to fit a file size limit', async ({ page, audit }) => {
  await start(page, audit, 'resize-image', ['photo-gps.jpg']);
  await page.locator('#mode-size').check();
  await page.fill('#target-size', '40');
  await page.selectOption('#target-unit', 'kb');
  const out = await run(page);
  expect(out.bytes.length).toBeLessThanOrEqual(40 * 1024);
  expect(imageInfo(out.bytes).type).toBe('jpeg');
});

test('convert PNG to WebP', async ({ page, audit }) => {
  await start(page, audit, 'convert-image', ['sample.png']);
  await page.selectOption('#output-format', 'image/webp');
  const out = await run(page);
  expect(out.name).toMatch(/\.webp$/);
  expect(imageInfo(out.bytes)).toEqual({ type: 'webp', width: 640, height: 480 });
});

test('convert HEIC (iPhone photo) to JPG on the device', async ({ page, audit }) => {
  await start(page, audit, 'convert-image?to=jpg', ['sample.heic']);
  await expect(page.locator('#output-format')).toHaveValue('image/jpeg');
  const out = await run(page);
  expect(out.name).toMatch(/\.jpe?g$/);
  expect(imageInfo(out.bytes)).toEqual({ type: 'jpeg', width: 400, height: 300 });
});

test('compress a JPG and show the sizes before and after', async ({ page, audit }) => {
  await start(page, audit, 'compress-image', ['photo-gps.jpg']);
  await page.locator('#quality').fill('40');
  await expect(page.locator('#quality-value')).toContainText('40%');
  const out = await run(page);
  const original = fs.statSync(fixture('photo-gps.jpg')).size;
  expect(imageInfo(out.bytes).type).toBe('jpeg');
  expect(out.bytes.length).toBeLessThan(original);
  await expect(page.locator('[data-result]')).toContainText(/KB → .*KB \(\d+% smaller\)/);
});

test('batch: resize 3 pictures and download one ZIP', async ({ page, audit }) => {
  await start(page, audit, 'resize-image', ['batch-1.jpg', 'batch-2.jpg', 'batch-3.png']);
  await page.locator('#mode-percent').check();
  await page.fill('#percent', '50');
  const out = await run(page);
  expect(out.name).toMatch(/\.zip$/);
  const entries = await zipEntries(out.bytes);
  expect(entries.map((e) => e.name).sort()).toEqual(
    ['batch-1-resized.jpg', 'batch-2-resized.jpg', 'batch-3-resized.png'].sort()
  );
  for (const e of entries) expect(['jpeg', 'png']).toContain(imageInfo(e.bytes).type);
  await expect(page.locator('[data-result]')).toHaveCount(3);
  // Download again from the button.
  const again = await download(page, () => page.click('#download-zip'));
  expect((await zipEntries(again.bytes)).length).toBe(3);
});

for (const [tool, setup] of [
  ['resize-image', (page) => page.fill('#width', '512')],
  ['convert-image', () => {}],
  ['compress-image', () => {}],
  ['rotate-image', () => {}],
  ['remove-image-details', () => {}],
]) {
  test(`${tool}: GPS, date and camera details are removed`, async ({ page, audit }) => {
    await start(page, audit, tool, ['photo-gps.jpg']);
    await setup(page);
    const out = await run(page);
    expect(metadataFound(out.bytes)).toEqual([]);
  });
}

test('rotate a picture a quarter turn', async ({ page, audit }) => {
  await start(page, audit, 'rotate-image', ['sample.png']); // 640 × 480
  await page.locator('input[name=angle][value="90"]').check();
  const out = await run(page);
  expect(imageInfo(out.bytes)).toMatchObject({ width: 480, height: 640 });
});

test('crop a picture to a square and turn it', async ({ page, audit }) => {
  await audit.open(page, 'crop-image');
  await page.setInputFiles('#file-input', fixture('photo-gps.jpg')); // 1024 × 768
  await expect(page.locator('#crop-editor')).toBeVisible();
  await page.locator('[data-ratio="1:1"]').click();
  await page.click('#rotate-right');
  const out = await run(page);
  const info = imageInfo(out.bytes);
  expect(info.width).toBe(info.height);
  expect(info.width).toBeGreaterThan(100);
  expect(metadataFound(out.bytes)).toEqual([]);
});
