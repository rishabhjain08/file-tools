#!/usr/bin/env node
// Runs after BentoPDF's own `npm run build` and hardens the output in dist/:
//
//  1. copies every engine, font and data file the site needs into dist/wasm/
//     (no CDN at runtime; versions are pinned in site/package-lock.json)
//  2. replaces BentoPDF's service worker with site/security/sw.js
//  3. moves inline <script> blocks into same-origin files, so the policy never
//     needs 'unsafe-inline' for scripts
//  4. injects the Content-Security-Policy meta tag and the page guard as the
//     very first elements of <head> in every HTML file
//  5. removes files that only make sense on other hosts (_headers) and
//     BentoPDF's own blog and funding file (its author's posts, canonical to
//     bentopdf.com; nothing on this site links to them)
//
// Usage: node site/scripts/postbuild.mjs [distDir]   (BASE_URL env, default /file-tools/)
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { metaPolicy, headerPolicies, allowedExternalOrigins, pageOfFile, RELAY_PAGES, TSA_RELAY_ORIGIN } from '../security/policy.mjs';
import { collectLinkTargets, networkLock } from '../security/link-targets.mjs';
import { TSA_URLS } from '../security/tsa-relay.mjs';
import { MAX_REQUEST_BYTES } from '../relay/tsa-relay.mjs';
import { OCR_LANGUAGES, OCR_FONTS, EDITOR_FONTS } from '../assets/manifest.mjs';

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repoRoot = path.resolve(siteDir, '..');
const dist = path.resolve(process.argv[2] || path.join(repoRoot, 'dist'));
const base = (process.env.BASE_URL || '/file-tools/').replace(/\/?$/, '/');
const SITE_URL = process.env.SITE_URL || 'https://rishabhjain08.github.io';

const rootModules = path.join(repoRoot, 'node_modules');
const siteModules = path.join(siteDir, 'node_modules');

function log(msg) {
  console.log(`[file-tools] ${msg}`);
}

function copy(from, to) {
  if (!fs.existsSync(from)) throw new Error(`missing asset: ${from}`);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

// ---------------------------------------------------------------- 1. assets
function copyAssets() {
  const wasm = path.join(dist, 'wasm');
  fs.rmSync(wasm, { recursive: true, force: true });

  // PyMuPDF (Pyodide + wheels): VITE_WASM_PYMUPDF_URL = <base>wasm/pymupdf/
  const pymupdf = path.join(siteModules, '@bentopdf/pymupdf-wasm');
  copy(path.join(pymupdf, 'dist'), path.join(wasm, 'pymupdf/dist'));
  copy(path.join(pymupdf, 'assets'), path.join(wasm, 'pymupdf/assets'));
  copy(path.join(pymupdf, 'LICENSE'), path.join(wasm, 'pymupdf/LICENSE'));

  // Ghostscript: VITE_WASM_GS_URL = <base>wasm/gs/
  const gs = path.join(siteModules, '@bentopdf/gs-wasm');
  for (const f of fs.readdirSync(path.join(gs, 'assets'))) {
    copy(path.join(gs, 'assets', f), path.join(wasm, 'gs', f));
  }
  copy(path.join(gs, 'LICENSE'), path.join(wasm, 'gs/LICENSE'));

  // CoherentPDF: VITE_WASM_CPDF_URL = <base>wasm/cpdf/
  const cpdf = path.join(siteModules, 'coherentpdf');
  copy(
    path.join(cpdf, 'dist/coherentpdf.browser.min.js'),
    path.join(wasm, 'cpdf/coherentpdf.browser.min.js')
  );
  for (const f of ['LICENSE', 'LICENSE.md', 'LICENSE.txt']) {
    if (fs.existsSync(path.join(cpdf, f))) copy(path.join(cpdf, f), path.join(wasm, 'cpdf', f));
  }

  // Tesseract OCR: worker + core come from BentoPDF's own (pinned) tesseract.js
  copy(
    path.join(rootModules, 'tesseract.js/dist/worker.min.js'),
    path.join(wasm, 'ocr/worker.min.js')
  );
  const core = path.join(rootModules, 'tesseract.js-core');
  for (const f of fs.readdirSync(core)) {
    if (/^tesseract-core.*\.(js|wasm)$/.test(f)) {
      copy(path.join(core, f), path.join(wasm, 'ocr/core', f));
    }
  }
  for (const lang of OCR_LANGUAGES) {
    copy(
      path.join(siteModules, `@tesseract.js-data/${lang}/4.0.0_best_int/${lang}.traineddata.gz`),
      path.join(wasm, `ocr/lang-data/${lang}.traineddata.gz`)
    );
  }
  for (const font of OCR_FONTS) {
    const src = path.join(siteDir, 'assets/ocr-fonts', font.file);
    const actual = sha256(src);
    if (actual !== font.sha256) {
      throw new Error(`OCR font ${font.file} hash mismatch: ${actual}`);
    }
    copy(src, path.join(wasm, 'ocr/fonts', font.file));
  }
  copy(path.join(siteDir, 'assets/ocr-fonts/OFL.txt'), path.join(wasm, 'ocr/fonts/OFL.txt'));

  // PDF editor fallback fonts: VITE_EMBEDPDF_FONTS_URL = <base>wasm/embedpdf-fonts
  // The editor asks for "<pack>@<version>/fonts/<file>", so keep that layout.
  for (const { pack, version, file } of EDITOR_FONTS) {
    const pkg = path.join(siteModules, '@embedpdf', pack);
    const installed = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
    if (installed !== version) throw new Error(`@embedpdf/${pack} is ${installed}, expected ${version}`);
    copy(
      path.join(pkg, 'fonts', file),
      path.join(wasm, `embedpdf-fonts/${pack}@${version}/fonts/${file}`)
    );
  }
  log(`copied self-hosted engines and data into ${path.relative(repoRoot, wasm)}/`);
}

// ---------------------------------------------------------- 2. service worker
function installServiceWorker() {
  // Links to other sites that the built pages show: the network lock lets
  // exactly these open (site/security/link-targets.mjs).
  const links = collectLinkTargets(dist, new URL(SITE_URL).host);
  const template = fs.readFileSync(path.join(siteDir, 'security/sw.js'), 'utf8');
  const sw = template
    .replace('__HEADER_CSP__', JSON.stringify(headerPolicies()))
    .replace('__ALLOWED_EXTERNAL_ORIGINS__', JSON.stringify(allowedExternalOrigins()))
    .replace('__NETWORK_LOCK__', JSON.stringify(networkLock(links)))
    .replace(
      '__TSA_RELAY__',
      JSON.stringify(
        TSA_RELAY_ORIGIN
          ? { origin: TSA_RELAY_ORIGIN, targets: TSA_URLS, maxBytes: MAX_REQUEST_BYTES }
          : null
      )
    );
  if (sw.includes('__')) {
    const left = sw.match(/__[A-Z_]+__/g);
    if (left) throw new Error(`unfilled placeholder in sw.js: ${left.join(', ')}`);
  }
  fs.writeFileSync(path.join(dist, 'sw.js'), sw);

  const guard = fs
    .readFileSync(path.join(siteDir, 'security/guard.js'), 'utf8')
    .replace('/*__LINK_TARGETS__*/[]', JSON.stringify(links))
    .replace(
      '/*__RELAY__*/null',
      JSON.stringify(RELAY_PAGES.length ? { origins: allowedExternalOrigins(), pages: RELAY_PAGES } : null)
    );
  if (/__[A-Z_]+__/.test(guard)) throw new Error('unfilled placeholder in guard.js');
  const hash = crypto.createHash('sha256').update(guard).digest('hex').slice(0, 10);
  const guardName = `assets/file-tools-guard-${hash}.js`;
  fs.writeFileSync(path.join(dist, guardName), guard);
  log('installed service worker and page guard');
  return guardName;
}

// ------------------------------------------------ 3 + 4. HTML hardening
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (full === path.join(dist, 'wasm')) continue;
      walk(full, out);
    } else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

const EXECUTABLE_TYPES = new Set(['', 'module', 'text/javascript', 'application/javascript']);
// An end tag is "</script" followed by anything up to ">" (e.g. "</script >").
const inlineScriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi;

/** Applies a removing replace until nothing changes, so no fragment can survive. */
function replaceUntilStable(text, re, fn) {
  for (;;) {
    const next = text.replace(re, fn);
    if (next === text) return next;
    text = next;
  }
}

function externalizeInlineScripts(file, html) {
  let count = 0;
  const out = replaceUntilStable(html, inlineScriptRe, (whole, attrs, body) => {
    if (/\bsrc\s*=/.test(attrs)) return whole;
    const typeMatch = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
    const type = typeMatch ? typeMatch[1].toLowerCase() : '';
    if (!EXECUTABLE_TYPES.has(type)) return whole; // e.g. application/ld+json data
    if (!body.trim()) return '';
    const hash = crypto.createHash('sha256').update(body).digest('hex').slice(0, 12);
    const name = `${path.basename(file, '.html')}.inline-${hash}.js`;
    fs.writeFileSync(path.join(path.dirname(file), name), body);
    count++;
    return `<script${attrs} src="./${name}"></script>`;
  });
  return { html: out, count };
}

function injectHead(html, guardSrc, page) {
  const charsetRe = /<meta\s+charset=["']?[^"'>\s]+["']?\s*\/?>\s*/i;
  const withoutCharset = html.replace(charsetRe, '');
  const block =
    `\n    <meta charset="UTF-8" />` +
    `\n    <meta http-equiv="Content-Security-Policy" content="${metaPolicy(page)}" />` +
    `\n    <meta name="referrer" content="same-origin" />` +
    `\n    <script src="${guardSrc}" data-base="${base}"></script>`;
  const headRe = /<head\b[^>]*>/i;
  if (!headRe.test(withoutCharset)) throw new Error('no <head> element');
  return withoutCharset.replace(headRe, (h) => h + block);
}

// Search-engine metadata that names another site: BentoPDF's structured data
// (its organisation, author and social accounts) and share-preview tags
// pointing at bentopdf.com. Browsers never load these; the site is no-index,
// so they serve no purpose here and only mislabel the pages.
function stripForeignMetadata(html) {
  const own = new URL(SITE_URL).host;
  const foreign = (text) =>
    [...text.matchAll(/https?:\/\/([^/"'\s<>]+)/g)].some(([, host]) => host !== own);
  const withoutLd = replaceUntilStable(
    html,
    /<script[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script\b[^>]*>\s*/gi,
    (m) => (foreign(m) ? '' : m)
  );
  return withoutLd
    .replace(/<meta\s+(?:property|name)=["'](?:og|twitter):[^"']*["'][^>]*>\s*/gi, (m) => {
      const content = m.match(/content=["']([^"']*)["']/i)?.[1] ?? '';
      return /^https?:\/\//i.test(content) && foreign(content) ? '' : m;
    });
}

// Page titles say "... | BentoPDF"; this site is "File Tools". Only titles
// change: credits in the page text (e.g. "BentoPDF's own engine") stay.
function rebrandTitles(html) {
  return html
    .replace(/(<title[^>]*>)([\s\S]*?)(<\/title>)/i, (_, open, text, close) => open + text.replace(/BentoPDF/g, 'File Tools') + close)
    .replace(/(<meta\s+(?:property|name)=["'](?:og:title|twitter:title|og:site_name|apple-mobile-web-app-title|application-name)["'][^>]*content=["'])([^"']*)/gi, (_, start, text) => start + text.replace(/BentoPDF/g, 'File Tools'));
}

function hardenHtml(guardName) {
  const files = walk(dist);
  let inlineMoved = 0;
  for (const file of files) {
    let html = fs.readFileSync(file, 'utf8');
    if (html.includes('http-equiv="Content-Security-Policy"')) {
      throw new Error(`${file} already has a CSP meta tag; refusing to add a second one`);
    }
    html = rebrandTitles(stripForeignMetadata(html));
    const ext = externalizeInlineScripts(file, html);
    inlineMoved += ext.count;
    html = injectHead(ext.html, `${base}${guardName}`, pageOfFile(path.relative(dist, file)));
    fs.writeFileSync(file, html);
  }
  log(`added CSP + guard to ${files.length} HTML files; moved ${inlineMoved} inline script(s) to files`);
}

// ---------------------------------------------------------------- 4b. brand
// File Tools' own logo and app manifest instead of BentoPDF's (whose
// manifest also starts at "/", not at this site's base path).
function installBrand() {
  const brand = path.join(siteDir, 'assets/brand');
  const images = path.join(dist, 'images');
  copy(path.join(brand, 'logo.svg'), path.join(images, 'favicon.svg'));
  copy(path.join(brand, 'logo-no-bg.svg'), path.join(images, 'favicon-no-bg.svg'));
  for (const f of ['favicon.png', 'favicon-192x192.png', 'favicon-512x512.png', 'apple-touch-icon.png']) {
    copy(path.join(brand, f), path.join(images, f));
  }
  copy(path.join(brand, 'favicon.ico'), path.join(dist, 'favicon.ico'));
  const manifest = {
    name: 'File Tools',
    short_name: 'File Tools',
    description: 'Free, private tools for PDFs and pictures. Your files never leave your device.',
    start_url: base,
    scope: base,
    display: 'standalone',
    background_color: '#111827',
    theme_color: '#4f46e5',
    icons: [
      { src: `${base}images/favicon-192x192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${base}images/favicon-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
    ],
  };
  fs.writeFileSync(path.join(dist, 'site.webmanifest'), `${JSON.stringify(manifest, null, 2)}\n`);
  log('installed File Tools logo, icons and app manifest');
}

// ------------------------------------------------------------- 5. clean-up
function removeOtherHostFiles() {
  for (const f of ['_headers', 'blog', '.well-known/funding-manifest-urls']) {
    fs.rmSync(path.join(dist, f), { force: true, recursive: true });
  }
}

if (!fs.existsSync(path.join(dist, 'index.html'))) {
  throw new Error(`${dist} has no index.html; run the build first`);
}
removeOtherHostFiles();
copyAssets();
const guardName = installServiceWorker();
hardenHtml(guardName);
installBrand();
log('done');
