#!/usr/bin/env node
// Renders site/assets/brand/logo.svg into the PNG and ICO icons the site
// uses (favicons, phone home-screen icons). Run after changing the logo:
//   node site/scripts/make-brand-icons.mjs
// Uses the Playwright Chromium from site/node_modules. Output is committed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../assets/brand');
const svg = fs.readFileSync(path.join(dir, 'logo.svg'), 'utf8');
const SIZES = { 'favicon-32.png': 32, 'favicon.png': 96, 'apple-touch-icon.png': 180, 'favicon-192x192.png': 192, 'favicon-512x512.png': 512 };

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [name, size] of Object.entries(SIZES)) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
  await page.screenshot({ path: path.join(dir, name), omitBackground: true });
}
await browser.close();

// favicon.ico: a single 32x32 PNG wrapped in an ICO header.
const png = fs.readFileSync(path.join(dir, 'favicon-32.png'));
const header = Buffer.alloc(22);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
header.writeUInt8(32, 6); header.writeUInt8(32, 7); header.writeUInt8(0, 8); header.writeUInt8(0, 9);
header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12);
header.writeUInt32LE(png.length, 14); header.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(dir, 'favicon.ico'), Buffer.concat([header, png]));
fs.rmSync(path.join(dir, 'favicon-32.png'));
console.log(`wrote ${Object.keys(SIZES).length} icons to ${dir}`);
