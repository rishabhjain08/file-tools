#!/usr/bin/env node
// Checks the published site from the outside, the way a visitor gets it:
// each page answers 200, carries this repository's exact security policy as
// its first tag, is File Tools (not raw source or a stale BentoPDF build), and
// the service worker is the one this repository builds.
// Usage: node site/scripts/check-live-site.mjs [https://rishabhjain08.github.io/file-tools/]
// Writes a table to GITHUB_STEP_SUMMARY when run in GitHub Actions.
import fs from 'node:fs';
import { metaPolicy, allowedExternalOrigins } from '../security/policy.mjs';

const base = new URL(process.argv[2] || 'https://rishabhjain08.github.io/file-tools/');
const PAGES = ['', 'all-tools', 'merge-pdf', 'compress-pdf', 'resize-image', 'convert-image', 'privacy-and-source'];
const policy = metaPolicy();
const escapeHtml = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

async function get(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(new URL(path, base), { redirect: 'follow', signal: AbortSignal.timeout(20000) });
      return { status: res.status, text: await res.text() };
    } catch (e) {
      if (attempt >= 3) return { status: 0, text: '', error: e.name };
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
    check(label, false, error ? `request failed (${error})` : `HTTP ${status}`);
    continue;
  }
  const head = text.slice(0, 2000);
  const first = /<head[^>]*>\s*<meta charset="utf-8"\s*\/?>\s*<meta http-equiv="Content-Security-Policy" content="([^"]*)"/i.exec(head);
  const csps = text.match(/http-equiv="Content-Security-Policy"/gi) || [];
  const title = /<title>([^<]*)<\/title>/i.exec(text)?.[1] || '';
  const problems = [];
  if (!first) problems.push('policy is not the first tag');
  else if (first[1] !== escapeHtml(policy) && first[1] !== policy) problems.push('policy differs from this repository');
  if (csps.length !== 1) problems.push(`${csps.length} policy tags`);
  if (!title || /BentoPDF/.test(title) || !/File Tools/.test(text)) problems.push('not a File Tools page');
  if (/\{\{>|\{\{baseUrl\}\}/.test(text)) problems.push('unbuilt template text (raw source served)');
  check(label, problems.length === 0, problems.join('; ') || 'HTTP 200, policy first, File Tools page');
}

const sw = await get('sw.js');
const swOk =
  sw.status === 200 &&
  sw.text.includes('File Tools service worker') &&
  sw.text.includes(`const ALLOWED_EXTERNAL_ORIGINS = ${JSON.stringify(allowedExternalOrigins())};`);
check(`/${base.pathname.replace(/^\//, '')}sw.js`, swOk, swOk ? 'File Tools service worker, same allow-list as this repository' : `HTTP ${sw.status}, not this repository's service worker`);

const md = [
  `### Live site check: ${base.href}`,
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
