#!/usr/bin/env node
// Adds an OCR language to the site, fully self-hosted:
//  1. installs its Tesseract data package (exact version, in site/package.json)
//  2. downloads the matching Noto font for the PDF text layer, if the script
//     (alphabet) is new, from the pinned commit BentoPDF itself uses
//  3. records both in site/assets/manifest.mjs (with the font's SHA-256)
//
//   node site/scripts/add-ocr-language.mjs <tesseract-code>   e.g. tam, jpn, fra
//
// Then build and audit (see PRIVACY-HARDENING.md, "Adding an OCR language"),
// and commit site/package.json, site/package-lock.json,
// site/assets/manifest.mjs and any new file in site/assets/ocr-fonts/.
// Needs network access to registry.npmjs.org and raw.githubusercontent.com.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(siteDir, '..');
const manifestFile = path.join(siteDir, 'assets/manifest.mjs');
const fontDir = path.join(siteDir, 'assets/ocr-fonts');

const code = process.argv[2];
if (!code || !/^[a-z_]{3,12}$/.test(code)) {
  console.error('usage: node site/scripts/add-ocr-language.mjs <tesseract-code>  (e.g. tam, jpn, chi_sim)');
  process.exit(2);
}
const { OCR_LANGUAGES, OCR_FONTS } = await import(manifestFile);
if (OCR_LANGUAGES.includes(code)) {
  console.log(`${code} is already included.`);
  process.exit(0);
}

// BentoPDF's own language -> font table (src/js/config/font-mappings.ts).
const mappings = fs.readFileSync(path.join(repoRoot, 'src/js/config/font-mappings.ts'), 'utf8');
const langBlock = mappings.slice(mappings.indexOf('languageToFontFamily'), mappings.indexOf('fontFamilyToUrl'));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const family = langBlock.match(new RegExp(`\\b${escapeRe(code)}:\\s*'([^']+)'`))?.[1] || 'Noto Sans';
const urlBlock = mappings.slice(mappings.indexOf('fontFamilyToUrl'));
const upstreamUrl = urlBlock.match(new RegExp(`'${escapeRe(family)}':\\s*'([^']+)'`))?.[1];
if (!upstreamUrl) throw new Error(`No font URL for "${family}" in font-mappings.ts`);
const fontFile = upstreamUrl.split('/').pop();

// 1. Tesseract data
const pkg = `@tesseract.js-data/${code}`;
console.log(`Installing ${pkg} (exact version) ...`);
const npm = spawnSync('npm', ['install', '--save-exact', '--ignore-scripts', pkg], { cwd: siteDir, stdio: 'inherit' });
if (npm.status !== 0) {
  console.error(`Could not install ${pkg}. Check the code at https://www.npmjs.com/org/tesseract.js-data`);
  process.exit(1);
}
const dataFile = path.join(siteDir, 'node_modules', pkg, '4.0.0_best_int', `${code}.traineddata.gz`);
if (!fs.existsSync(dataFile)) throw new Error(`${pkg} has no 4.0.0_best_int/${code}.traineddata.gz`);

// 2. Font (skip if this script already has one)
let fontEntry = OCR_FONTS.find((f) => f.family === family);
if (!fontEntry) {
  // rawcdn.githack.com serves GitHub files; fetch the same pinned file from GitHub.
  const rawUrl = upstreamUrl.replace(
    /^https:\/\/rawcdn\.githack\.com\/([^/]+)\/([^/]+)\/([^/]+)\//,
    'https://raw.githubusercontent.com/$1/$2/$3/'
  );
  // Only ever download from Google's pinned font repositories.
  if (!/^https:\/\/raw\.githubusercontent\.com\/googlefonts\/noto-(fonts|cjk)\/[0-9a-f]{40}\//.test(rawUrl)) {
    throw new Error(`Refusing to download a font from an unexpected address: ${rawUrl}`);
  }
  console.log(`Downloading ${family} from ${rawUrl} ...`);
  const res = await fetch(rawUrl);
  if (!res.ok) throw new Error(`Font download failed: HTTP ${res.status}`);
  const bytes = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(path.join(fontDir, fontFile), bytes);
  fontEntry = { family, file: fontFile, sha256: crypto.createHash('sha256').update(bytes).digest('hex'), source: rawUrl };
}

// 3. Manifest
let manifest = fs.readFileSync(manifestFile, 'utf8');
manifest = manifest.replace(
  /export const OCR_LANGUAGES = \[([^\]]*)\];/,
  `export const OCR_LANGUAGES = ${JSON.stringify([...OCR_LANGUAGES, code]).replace(/"/g, "'").replace(/,/g, ', ')};`
);
if (!OCR_FONTS.some((f) => f.family === family)) {
  const entry = `  {\n    family: '${family}',\n    file: '${fontEntry.file}',\n    sha256: '${fontEntry.sha256}',\n    // ${fontEntry.source}\n  },\n];`;
  manifest = manifest.replace(/(export const OCR_FONTS = \[[\s\S]*?)\n\];/, `$1\n${entry}`);
}
fs.writeFileSync(manifestFile, manifest);

console.log(`
Added ${code} (font: ${family}).
Next:
  node site/scripts/build.mjs && (cd site && npm run scan && npm run audit)
  git add site/package.json site/package-lock.json site/assets/
Fonts are SIL Open Font License 1.1 (noto-cjk fonts too); see THIRD-PARTY-NOTICES.md.`);
