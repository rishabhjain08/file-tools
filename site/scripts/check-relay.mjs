#!/usr/bin/env node
// Checks a deployed timestamp relay from the outside:
//   - each timestamp authority answers a real request through it (information:
//     an authority can be down without anything being wrong with the relay);
//   - it refuses what it must refuse (these must pass).
// Usage: node site/scripts/check-relay.mjs https://file-tools-tsa-relay.<name>.workers.dev
// Writes a table to GITHUB_STEP_SUMMARY when run in GitHub Actions.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { TSA_URLS, DEFAULT_ALLOWED_ORIGINS } from '../relay/tsa-relay.mjs';

const relay = process.argv[2] || process.env.TSA_RELAY_URL;
if (!relay) {
  console.error('Usage: node site/scripts/check-relay.mjs <relay url>');
  process.exit(2);
}
const base = new URL(relay).origin;
const origin = DEFAULT_ALLOWED_ORIGINS[0];

// The same shape of request the PDF signer sends: version 1, SHA-256
// fingerprint, certReq true.
function timestampRequest() {
  const digest = crypto.createHash('sha256').update(`relay check ${Date.now()}`).digest();
  const oid = [0x06, 0x09, 0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01];
  const alg = [0x30, oid.length + 2, ...oid, 0x05, 0x00];
  const imprint = [0x30, alg.length + 34, ...alg, 0x04, 0x20, ...digest];
  const body = [0x02, 0x01, 0x01, ...imprint, 0x01, 0x01, 0xff];
  return Uint8Array.from([0x30, body.length, ...body]);
}

// PKIStatus of a TimeStampResp: 0 granted, 1 granted with mods, 2+ refused.
function replyStatus(buf) {
  const tlv = (pos) => {
    let len = buf[pos + 1];
    let start = pos + 2;
    if (len & 0x80) {
      const n = len & 0x7f;
      len = 0;
      for (let i = 0; i < n; i++) len = len * 256 + buf[pos + 2 + i];
      start = pos + 2 + n;
    }
    return { tag: buf[pos], start, end: start + len };
  };
  const outer = tlv(0);
  const statusInfo = tlv(outer.start);
  const status = tlv(statusInfo.start);
  return status.tag === 0x02 ? buf[status.start] : -1;
}

// Report values are limited to a 3-digit code and a plain error name.
const httpCode = (n) => (Number.isInteger(n) && n >= 100 && n <= 599 ? n : 0);
const errorName = (e) => (/^[A-Za-z]{1,40}$/.test(e?.name) ? e.name : 'Error');

const send = (target, init = {}) =>
  fetch(`${base}/?url=${encodeURIComponent(target)}`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/timestamp-query', ...(init.headers || {}) },
    body: init.body ?? timestampRequest(),
    signal: AbortSignal.timeout(20000),
  });

const rows = [];
let granted = 0;
for (const target of TSA_URLS) {
  try {
    const res = await send(target);
    const bytes = new Uint8Array(await res.arrayBuffer());
    // Only fixed wording and the relay's HTTP status code reach the report:
    // nothing read from a reply body is written anywhere.
    const isGranted = res.status === 200 && [0, 1].includes(replyStatus(bytes));
    if (isGranted) granted++;
    rows.push([
      target,
      isGranted
        ? 'timestamp granted'
        : res.status === 200
          ? 'the authority refused the request'
          : `relay answered ${httpCode(res.status)} (authority unreachable or bad reply)`,
    ]);
  } catch (e) {
    rows.push([target, `request failed (${errorName(e)})`]);
  }
}

const must = [
  ['GET with data', () => fetch(`${base}/?url=${encodeURIComponent(TSA_URLS[0])}&d=x`, { headers: { Origin: origin } }), 405],
  ['another website', () => send(TSA_URLS[0], { headers: { Origin: 'https://example.org' } }), 403],
  ['an address that is not a TSA', () => send('https://example.org/collect'), 403],
  ['text instead of a timestamp request', () => send(TSA_URLS[0], { headers: { 'Content-Type': 'text/plain' }, body: 'secret' }), 415],
  ['too large', () => send(TSA_URLS[0], { body: new Uint8Array(4096) }), 413],
  ['not a timestamp request', () => send(TSA_URLS[0], { body: new TextEncoder().encode('secret') }), 400],
];
let failures = 0;
const refusals = [];
for (const [name, run, expected] of must) {
  let got;
  try {
    got = httpCode((await run()).status);
  } catch (e) {
    got = `request failed (${errorName(e)})`;
  }
  const ok = got === expected;
  if (!ok) failures++;
  refusals.push([name, `${got}`, ok ? 'ok' : `FAIL (expected ${expected})`]);
}

const md = [
  `### Timestamp relay check: ${base}`,
  '',
  '| Timestamp authority | Result |',
  '| --- | --- |',
  ...rows.map((r) => `| ${r[0]} | ${r[1]} |`),
  '',
  '| Must be refused | Answer | |',
  '| --- | --- | --- |',
  ...refusals.map((r) => `| ${r[0]} | ${r[1]} | ${r[2]} |`),
  '',
  granted ? `${granted} of ${TSA_URLS.length} authorities granted a timestamp.` : 'No authority granted a timestamp.',
].join('\n');
console.log(md);
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`);
if (failures) {
  console.error(`\n${failures} refusal check(s) failed: the relay accepts something it must not.`);
  process.exit(1);
}
if (!granted) {
  console.error('\nNo timestamp authority answered through the relay.');
  process.exit(1);
}
