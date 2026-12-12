#!/usr/bin/env node
// Checks which trusted timestamp servers (TSA) a web page could use directly.
// A browser on an https site can only call a TSA that (1) answers over https
// and (2) allows cross-site requests (CORS). This sends the same "preflight"
// request a browser would, from this site's origin, and reports the result.
// Nothing is changed: add passing servers to ALLOWED_TSA_ORIGINS in
// site/security/policy.mjs by hand, after review.
//
//   node site/scripts/check-tsa-cors.mjs
// Runs in GitHub Actions (the sandbox this site was built in could not reach
// these hosts). Needs Node 20+.
import fs from 'node:fs';

const ORIGIN = process.env.SITE_ORIGIN || 'https://rishabhjain08.github.io';
// BentoPDF's presets (src/js/config/timestamp-tsa.ts), tried over https.
const CANDIDATES = [
  ['DigiCert', 'https://timestamp.digicert.com'],
  ['Sectigo', 'https://timestamp.sectigo.com'],
  ['SSL.com', 'https://ts.ssl.com'],
  ['FreeTSA', 'https://freetsa.org/tsr'],
  ['MeSign', 'https://tsa.mesign.com'],
  ['Entrust', 'https://timestamp.entrust.net/TSS/RFC3161sha2TS'],
  ['Apple', 'https://timestamp.apple.com/ts01'],
];

async function check([name, url]) {
  const result = { name, url, preflight: '', allowOrigin: '', ok: false };
  try {
    const res = await fetch(url, {
      method: 'OPTIONS',
      headers: {
        Origin: ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type',
      },
      signal: AbortSignal.timeout(15_000),
    });
    const allowOrigin = res.headers.get('access-control-allow-origin') || '';
    const allowMethods = (res.headers.get('access-control-allow-methods') || '').toUpperCase();
    const allowHeaders = (res.headers.get('access-control-allow-headers') || '').toLowerCase();
    result.preflight = `HTTP ${res.status}`;
    result.allowOrigin = allowOrigin || '(none)';
    result.ok =
      res.ok &&
      (allowOrigin === '*' || allowOrigin === ORIGIN) &&
      (allowMethods.includes('POST') || allowMethods === '*' || allowMethods === '') &&
      (allowHeaders.includes('content-type') || allowHeaders === '*');
  } catch (e) {
    result.preflight = `failed: ${e.cause?.code || e.message}`;
  }
  return result;
}

const results = await Promise.all(CANDIDATES.map(check));
const lines = [
  `### Timestamp servers usable from ${ORIGIN}`,
  '',
  '| Server | URL | Preflight | Access-Control-Allow-Origin | Usable |',
  '|---|---|---|---|---|',
  ...results.map((r) => `| ${r.name} | ${r.url} | ${r.preflight} | ${r.allowOrigin} | ${r.ok ? 'yes' : 'no'} |`),
  '',
  results.some((r) => r.ok)
    ? 'Servers marked "yes" can be added to ALLOWED_TSA_ORIGINS after review.'
    : 'No server allows direct browser access: timestamping stays off.',
];
console.log(lines.join('\n'));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
