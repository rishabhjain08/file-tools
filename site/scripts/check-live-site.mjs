#!/usr/bin/env node
// Checks the published site from the outside, the way a visitor gets it:
// each page answers 200, carries this repository's exact security policy as
// its first tag, is File Tools (not raw source or a stale BentoPDF build), and
// the service worker is the one this repository builds.
// Usage: node site/scripts/check-live-site.mjs [--structure-only] [https://rishabhjain08.github.io/file-tools/]
//   --structure-only  (pull requests) skip comparing the policy and the service
//                     worker with this checkout, which may change them; check
//                     only that the published site is a healthy File Tools build.
// Writes a table to GITHUB_STEP_SUMMARY when run in GitHub Actions.
import fs from 'node:fs';
import { metaPolicy, headerPolicies, allowedExternalOrigins } from '../security/policy.mjs';
import { lockProblems } from '../security/link-targets.mjs';

const args = process.argv.slice(2);
const structureOnly = args.includes('--structure-only');
const base = new URL(args.find((a) => !a.startsWith('--')) || 'https://rishabhjain08.github.io/file-tools/');
// timestamp-pdf: the one kind of page whose policy may list the timestamp relay.
const PAGES = ['', 'all-tools', 'merge-pdf', 'compress-pdf', 'resize-image', 'convert-image', 'privacy-and-source', 'timestamp-pdf'];
// Report values are fixed wording, a validated 3-digit code or a plain error
// name: nothing read from a response is written to the report.
const httpCode = (n) => (Number.isInteger(n) && n >= 100 && n <= 599 ? n : 0);
const errorName = (e) => (/^[A-Za-z]{1,40}$/.test(e?.name) ? e.name : 'Error');
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

async function get(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(new URL(path, base), { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      return { status: res.status, text: await res.text() };
    } catch (e) {
      if (attempt >= 3) return { status: 0, text: '', error: errorName(e) };
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

const rows = [];
let failures = 0;
const check = (what, ok, note) => {
  if (!ok) failures++;
  rows.push([what, ok ? 'ok' : 'FAIL', note]);
};

for (const page of PAGES) {
  const label = `/${base.pathname.replace(/^\//, '')}${page}`;
  const { status, text, error } = await get(page);
  if (status !== 200) {
    check(label, false, error ? `request failed (${error})` : `HTTP ${httpCode(status)}`);
    continue;
  }
  const head = text.slice(0, 2000);
  const first = /<head[^>]*>\s*<meta charset="utf-8"\s*\/?>\s*<meta http-equiv="Content-Security-Policy" content="([^"]*)"/i.exec(head);
  const csps = text.match(/http-equiv="Content-Security-Policy"/gi) || [];
  const title = /<title>([^<]*)<\/title>/i.exec(text)?.[1] || '';
  const problems = [];
  const policy = metaPolicy(page);
  if (!first) problems.push('policy is not the first tag');
  else if (!structureOnly && first[1] !== escapeHtml(policy) && first[1] !== policy) problems.push('policy differs from this repository');
  else if (structureOnly && !/default-src 'self'/.test(first[1].replace(/&#39;|&apos;/g, "'"))) problems.push('policy does not restrict to this site');
  if (csps.length !== 1) problems.push('not exactly one policy tag');
  if (!title || /BentoPDF/.test(title) || !/File Tools/.test(text)) problems.push('not a File Tools page');
  if (/\{\{>|\{\{baseUrl\}\}/.test(text)) problems.push('unbuilt template text (raw source served)');
  check(label, problems.length === 0, problems.join('; ') || 'HTTP 200, policy first, File Tools page');
}

const sw = await get('sw.js');
/** The NETWORK_LOCK value in a published service worker, or null. */
function readLock(text) {
  const m = text.match(/const NETWORK_LOCK = (\{[^\n]*\});/);
  try {
    return m ? JSON.parse(m[1]) : null;
  } catch {
    return null;
  }
}
const swOk =
  sw.status === 200 &&
  sw.text.includes('File Tools service worker') &&
  (structureOnly ||
    (sw.text.includes(`const ALLOWED_EXTERNAL_ORIGINS = ${JSON.stringify(allowedExternalOrigins())};`) &&
      lockProblems(readLock(sw.text)).length === 0 &&
      sw.text.includes(`const HEADER_CSP = ${JSON.stringify(headerPolicies())};`) &&
      sw.text.includes("headers.set('Connection-Allowlist'")));
check(`/${base.pathname.replace(/^\//, '')}sw.js`, swOk, swOk ? (structureOnly ? 'File Tools service worker' : 'File Tools service worker, same allow-list, policies and network lock as this repository') : `HTTP ${httpCode(sw.status)}, not this repository's service worker`);

const md = [
  `### Live site check${structureOnly ? ' (structure only)' : ''}: ${base.href}`,
  '',
  '| Address | Result | Details |',
  '| --- | --- | --- |',
  ...rows.map((r) => `| ${r[0]} | ${r[1]} | ${r[2]} |`),
  '',
  failures ? `${failures} check(s) failed.` : 'The live site is this repository\'s audited build.',
].join('\n');
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
process.exit(failures ? 1 : 0);
