#!/usr/bin/env node
// Static privacy scan of the built site (dist/). Fails (exit 1) when:
//  - an HTML page lacks the Content-Security-Policy as the first thing in
//    <head> (after the charset), or its policy differs from security/policy.mjs
//  - an HTML page still has an inline script, or loads anything (script,
//    style, image, frame, font, manifest, preload, form target...) from
//    another site
//  - page metadata (canonical, alternate, og:/twitter: tags) points at a
//    site other than this one
//  - a visible <a href> link goes to a host not listed in LINK_HOSTS
//  - CSS loads anything from another site
//  - code or data contains an outside address not reviewed in
//    security/url-inventory.mjs
//  - the service worker allows outside hosts the policy does not list
// Writes a full report to site/test-results/static-scan.json, including
// every outside link found.
//
//   node site/scripts/static-scan.mjs [dist]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { allowedExternalOrigins, headerPolicies, metaPolicy, pageOfFile, TSA_RELAY_ORIGIN } from '../security/policy.mjs';
import { collectLinkTargets, networkLock } from '../security/link-targets.mjs';
import { TSA_URLS } from '../security/tsa-relay.mjs';
import { MAX_REQUEST_BYTES } from '../relay/tsa-relay.mjs';
import { LINK_HOSTS, URL_INVENTORY } from '../security/url-inventory.mjs';

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.resolve(process.argv[2] || path.join(siteDir, '..', 'dist'));
const SITE_HOST = new URL(process.env.SITE_URL || 'https://rishabhjain08.github.io').host;

const TEXT_EXT = new Set(['.js', '.mjs', '.cjs', '.css', '.json', '.webmanifest', '.xml', '.txt', '.md', '.svg', '.map', '.py', '.ftl', '.ts']);
const BINARY_DIRS = ['wasm/ocr/lang-data'];

const failures = [];
const fail = (rule, detail) => failures.push({ rule, detail });
const report = { dist, links: {}, hosts: {}, pages: 0, textFiles: 0 };

const inventory = new Map();
for (const group of URL_INVENTORY) for (const h of group.hosts) inventory.set(h, group.kind);
const linkHosts = new Set(LINK_HOSTS.map((l) => l.host));

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}
const rel = (f) => path.relative(dist, f).split(path.sep).join('/');
const isExternal = (url) => /^(https?:)?\/\//i.test(url) && hostOf(url) !== SITE_HOST;
function hostOf(url) {
  try {
    return new URL(url, 'https://x.invalid').host;
  } catch {
    return '';
  }
}

// ------------------------------------------------------------------ HTML
// An end tag is "</script" followed by anything up to ">" (e.g. "</script >").
const SCRIPT_RE = /<script\b([^>]*)>([\s\S]*?)<\/script\b[^>]*>/gi;
function withoutScripts(html) {
  for (;;) {
    const next = html.replace(SCRIPT_RE, '');
    if (next === html) return next;
    html = next;
  }
}
const FETCHING = {
  script: ['src'], img: ['src', 'srcset'], iframe: ['src'], frame: ['src'], embed: ['src'],
  object: ['data'], source: ['src', 'srcset'], video: ['src', 'poster'], audio: ['src'],
  track: ['src'], input: ['src'], form: ['action'], base: ['href'], image: ['href', 'xlink:href'],
  use: ['href', 'xlink:href'], button: ['formaction'],
};
const LINK_FETCH_RELS = /\b(stylesheet|preload|modulepreload|prefetch|preconnect|dns-prefetch|icon|apple-touch-icon|manifest|mask-icon)\b/i;

function attrs(tag) {
  const out = {};
  for (const m of tag.matchAll(/([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? '';
  }
  return out;
}

function scanHtml(file) {
  const name = rel(file);
  const html = fs.readFileSync(file, 'utf8');
  report.pages++;

  const head = html.match(/<head[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
  const firstTags = [...head.matchAll(/<([a-zA-Z]+)\b[^>]*>/g)].slice(0, 2).map((m) => m[0]);
  const isCsp = (t) => /http-equiv=["']Content-Security-Policy["']/i.test(t || '');
  if (!/^<meta\s+charset=/i.test(firstTags[0] || '') || !isCsp(firstTags[1])) {
    fail('csp-first', `${name}: <head> must start with <meta charset> then the CSP meta tag`);
  } else if (attrs(firstTags[1]).content !== metaPolicy(pageOfFile(path.relative(dist, file)))) {
    fail('csp-value', `${name}: CSP differs from security/policy.mjs`);
  }
  if ((html.match(/http-equiv=["']Content-Security-Policy["']/gi) || []).length !== 1) {
    fail('csp-count', `${name}: needs exactly one CSP meta tag`);
  }

  for (const m of html.matchAll(SCRIPT_RE)) {
    const a = attrs(`<script ${m[1]}>`);
    const type = (a.type || '').toLowerCase();
    const executable = ['', 'module', 'text/javascript', 'application/javascript'].includes(type);
    if (executable && !a.src && m[2].trim()) fail('inline-script', `${name}: inline <script> (needs 'unsafe-inline')`);
  }
  if (/\son[a-z]+\s*=\s*["'][^"']*["']/i.test(withoutScripts(html))) {
    // Inline event handlers are blocked by the CSP anyway; report so they get fixed.
    const handler = html.match(/<[^>]+\s(on[a-z]+)\s*=/i)?.[1];
    if (handler) fail('inline-handler', `${name}: inline event handler ${handler}= (blocked by CSP)`);
  }

  for (const m of html.matchAll(/<([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/g)) {
    const tagName = m[1].toLowerCase();
    const a = attrs(m[0]);
    if (tagName === 'a') {
      if (a.href && isExternal(a.href)) {
        const host = hostOf(a.href);
        (report.links[a.href] ??= []).length < 3 && report.links[a.href].push(name);
        if (!linkHosts.has(host)) fail('link-host', `${name}: link to unlisted site ${a.href}`);
      }
      continue;
    }
    if (tagName === 'link') {
      if (a.href && isExternal(a.href)) {
        if (LINK_FETCH_RELS.test(a.rel || '')) fail('external-load', `${name}: <link rel="${a.rel}"> loads ${a.href}`);
        else fail('external-metadata', `${name}: <link rel="${a.rel}"> points at another site: ${a.href}`);
      }
      continue;
    }
    if (tagName === 'meta') {
      const c = a.content || '';
      if (/^https?:\/\//i.test(c) && isExternal(c)) fail('external-metadata', `${name}: <meta> points at another site: ${c}`);
      if (/^\d+;\s*url=/i.test(c) && isExternal(c.replace(/^\d+;\s*url=/i, ''))) fail('external-load', `${name}: meta refresh to ${c}`);
      continue;
    }
    for (const attr of FETCHING[tagName] || []) {
      const v = a[attr];
      if (!v) continue;
      const urls = attr === 'srcset' ? v.split(',').map((s) => s.trim().split(/\s+/)[0]) : [v];
      for (const u of urls) if (isExternal(u)) fail('external-load', `${name}: <${tagName} ${attr}> loads ${u}`);
    }
    if (a.style && /url\(\s*['"]?(https?:)?\/\//i.test(a.style)) fail('external-load', `${name}: inline style loads an outside url()`);
  }
  // Structured data (JSON-LD) is metadata: it must name this site only.
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script\b[^>]*>/gi)) {
    for (const u of m[1].matchAll(/https?:\/\/[^"'\s]+/g)) {
      const host = hostOf(u[0]);
      if (host !== SITE_HOST && inventory.get(host) !== 'identifier') {
        fail('external-metadata', `${name}: structured data points at another site: ${u[0]}`);
      }
    }
  }
}

// ------------------------------------------------------- code and data files
function scanText(file) {
  const name = rel(file);
  const text = fs.readFileSync(file, 'utf8');
  report.textFiles++;
  if (name.endsWith('.css')) {
    for (const m of text.matchAll(/(?:url\(\s*['"]?|@import\s+['"])((?:https?:)?\/\/[^'")\s]+)/gi)) {
      if (isExternal(m[1])) fail('external-load', `${name}: CSS loads ${m[1]}`);
    }
  }
  for (const m of text.matchAll(/\bhttps?:\/\/([a-zA-Z0-9][a-zA-Z0-9.-]*[a-zA-Z0-9])/g)) {
    const host = m[1];
    const entry = (report.hosts[host] ??= { kind: inventory.get(host) || 'UNREVIEWED', files: [] });
    if (entry.files.length < 5 && !entry.files.includes(name)) entry.files.push(name);
    if (entry.kind === 'UNREVIEWED' && (entry.context ??= []).length < 3) {
      // Show the surrounding text so a reviewer can tell a comment from a fetch.
      entry.context.push(text.slice(Math.max(0, m.index - 100), m.index + 80).replace(/\s+/g, ' '));
    }
  }
}

// --------------------------------------------------------- service worker
function scanServiceWorker() {
  const sw = path.join(dist, 'sw.js');
  if (!fs.existsSync(sw)) return fail('service-worker', 'dist/sw.js is missing');
  const text = fs.readFileSync(sw, 'utf8');
  const m = text.match(/ALLOWED_EXTERNAL_ORIGINS = (\[[^\]]*\])/);
  if (!m) return fail('service-worker', 'sw.js has no ALLOWED_EXTERNAL_ORIGINS list');
  const listed = JSON.parse(m[1]);
  if (JSON.stringify(listed) !== JSON.stringify(allowedExternalOrigins())) {
    fail('service-worker', `sw.js allows ${m[1]}, policy allows ${JSON.stringify(allowedExternalOrigins())}`);
  }
  const relay = text.match(/const TSA_RELAY = (null|\{[^\n]*\});/);
  const expectedRelay = TSA_RELAY_ORIGIN
    ? JSON.stringify({ origin: TSA_RELAY_ORIGIN, targets: TSA_URLS, maxBytes: MAX_REQUEST_BYTES })
    : 'null';
  if (!relay) fail('service-worker', 'sw.js has no TSA_RELAY setting');
  else if (relay[1] !== expectedRelay) fail('service-worker', `sw.js relay setting ${relay[1]} differs from ${expectedRelay}`);
  const lock = text.match(/const NETWORK_LOCK = (\{[^\n]*\});/);
  if (!lock) fail('service-worker', 'sw.js has no NETWORK_LOCK setting');
  else {
    const expected = JSON.stringify(networkLock(collectLinkTargets(dist, SITE_HOST)));
    if (lock[1] !== expected) fail('service-worker', `sw.js network lock ${lock[1]} differs from ${expected}`);
  }
  if (!text.includes("headers.set('Connection-Allowlist'")) fail('service-worker', 'sw.js does not send the network lock');
  const csp = text.match(/const HEADER_CSP = (\{[^\n]*\});/);
  if (!csp) fail('service-worker', 'sw.js has no HEADER_CSP setting');
  else if (csp[1] !== JSON.stringify(headerPolicies())) fail('service-worker', 'sw.js header policies differ from security/policy.mjs');
  else if (TSA_RELAY_ORIGIN && headerPolicies().standard.includes(TSA_RELAY_ORIGIN)) {
    fail('service-worker', 'the standard header policy must not list the timestamp relay');
  }
  if (/__[A-Z_]+__/.test(text)) fail('service-worker', 'sw.js has an unfilled placeholder');
  if (fs.existsSync(path.join(dist, '_headers'))) fail('service-worker', 'dist/_headers should not ship');
}

// -------------------------------------------------------------------- run
if (!fs.existsSync(path.join(dist, 'index.html'))) {
  console.error(`No build in ${dist}. Run: node site/scripts/build.mjs`);
  process.exit(1);
}
for (const file of walk(dist)) {
  const name = rel(file);
  if (BINARY_DIRS.some((d) => name.startsWith(`${d}/`))) continue;
  if (name.endsWith('.html')) scanHtml(file);
  else if (TEXT_EXT.has(path.extname(name).toLowerCase())) scanText(file);
}
scanServiceWorker();
for (const [host, info] of Object.entries(report.hosts)) {
  if (info.kind === 'UNREVIEWED') {
    fail(
      'unreviewed-host',
      `${host} appears in ${info.files.join(', ')}; review it and add it to site/security/url-inventory.mjs\n` +
        info.context.map((c) => `        context: …${c}…`).join('\n')
    );
  }
}

report.failures = failures;
const outDir = path.join(siteDir, 'test-results');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'static-scan.json'), JSON.stringify(report, null, 2));

const linkList = Object.keys(report.links).sort();
console.log(`Static scan of ${dist}: ${report.pages} pages, ${report.textFiles} code/data files.`);
console.log(`\nVisible links to other sites (${linkList.length}):`);
for (const l of linkList) console.log(`  ${l}`);
const byKind = {};
for (const [host, info] of Object.entries(report.hosts)) (byKind[info.kind] ??= []).push(host);
console.log('\nOutside addresses mentioned in code, by reviewed kind (none are allowed to load):');
for (const [kind, hosts] of Object.entries(byKind).sort()) console.log(`  ${kind} (${hosts.length}): ${hosts.sort().join(', ')}`);

if (failures.length) {
  const byRule = {};
  for (const f of failures) (byRule[f.rule] ??= []).push(f.detail);
  console.error(`\nFAILED: ${failures.length} problem(s)`);
  for (const [rule, details] of Object.entries(byRule)) {
    console.error(`  [${rule}] ${details.length}`);
    for (const d of details.slice(0, 15)) console.error(`    ${d}`);
    if (details.length > 15) console.error(`    ... ${details.length - 15} more`);
  }
  process.exit(1);
}
console.log('\nPASSED: no page loads anything from another site.');
