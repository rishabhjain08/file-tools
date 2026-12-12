#!/usr/bin/env node
// Builds the File Tools site: BentoPDF's own build, configured to load every
// engine from this site, followed by the hardening step (postbuild.mjs).
//
//   node site/scripts/build.mjs          full build (what GitHub Actions deploys)
//   QUICK=1 node site/scripts/build.mjs  vite only: no type-check, no language
//                                         pages (for local iteration only)
//
// All options below are BentoPDF's existing build options; none are invented.
import { spawnSync } from 'node:child_process';
import { OCR_LANGUAGES } from '../assets/manifest.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { disabledToolIds, TSA_RELAY_ORIGIN } from '../security/policy.mjs';

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(siteDir, '..');

const base = (process.env.BASE_URL || '/file-tools/').replace(/\/?$/, '/');
const wasm = `${base}wasm/`;

const env = {
  ...process.env,
  HUSKY: '0',
  BASE_URL: base,
  // Origin only: BentoPDF appends BASE_URL to canonical links itself.
  SITE_URL: process.env.SITE_URL || 'https://rishabhjain08.github.io',
  // Our additions (home page, image tools) are only wired in when this is set.
  FILE_TOOLS: 'true',
  // BentoPDF's own switches
  SIMPLE_MODE: 'true', // hides bentopdf.com marketing; no tool is removed
  DISABLE_GITHUB_STARS: 'true', // no call to api.github.com
  VITE_USE_CDN: 'false',
  VITE_BRAND_NAME: 'File Tools',
  VITE_FOOTER_TEXT: 'Free, private file tools. Your files never leave your device.',
  // Engines served from this site instead of cdn.jsdelivr.net
  VITE_WASM_PYMUPDF_URL: `${wasm}pymupdf/`,
  VITE_WASM_GS_URL: `${wasm}gs/`,
  VITE_WASM_CPDF_URL: `${wasm}cpdf/`,
  // OCR served from this site (all three must be set together)
  VITE_TESSERACT_WORKER_URL: `${wasm}ocr/worker.min.js`,
  VITE_TESSERACT_CORE_URL: `${wasm}ocr/core`,
  VITE_TESSERACT_LANG_URL: `${wasm}ocr/lang-data`,
  // Languages come from site/assets/manifest.mjs (add more with add-ocr-language.mjs).
  VITE_TESSERACT_AVAILABLE_LANGUAGES: OCR_LANGUAGES.join(','),
  VITE_OCR_FONT_BASE_URL: `${wasm}ocr/fonts`,
  // PDF editor fallback fonts served from this site
  VITE_EMBEDPDF_FONTS_URL: `${wasm}embedpdf-fonts`,
  // Tools that cannot work under the site's policy (reasons in policy.mjs)
  DISABLE_TOOLS: disabledToolIds().join(','),
  // The only proxy is the site's own timestamp relay (empty: timestamping off).
  // It refuses certificate-chain downloads, so those stay off either way.
  VITE_CORS_PROXY_URL: TSA_RELAY_ORIGIN ? `${TSA_RELAY_ORIGIN}/` : '',
  VITE_CORS_PROXY_SECRET: '',
};

function run(cmd, args, cwd) {
  console.log(`\n[file-tools] $ ${cmd} ${args.join(' ')}`);
  const result = spawnSync(cmd, args, { cwd, env, stdio: 'inherit' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

run('npm', ['run', process.env.QUICK ? 'build:docker' : 'build'], repoRoot);
run('node', [path.join(siteDir, 'scripts/postbuild.mjs'), path.join(repoRoot, 'dist')], repoRoot);
