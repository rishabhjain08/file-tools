// Unit tests for the timestamp relay (site/relay/tsa-relay.mjs).
// Run: node --test site/tests/relay/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import {
  handle,
  isTimeStampReq,
  TSA_URLS,
  MAX_REPLY_BYTES,
} from '../../relay/tsa-relay.mjs';

const require = createRequire(import.meta.url);
const ORIGIN = 'https://rishabhjain08.github.io';
const RELAY = 'https://file-tools-tsa-relay.example.workers.dev/';
const ENV = { ALLOWED_ORIGINS: ORIGIN };

// The exact request zgapdfsigner (BentoPDF's signer) sends, built with the
// same library calls as zgacertsutil.js TsaFetcher.queryTsa. Its createAsn1(true)
// stores the number 1, which forge writes as the character '1' (0x31); this
// was confirmed by capturing the request in the browser audit.
function signerRequest(data = 'document bytes') {
  const forge = require('node-forge');
  const { asn1 } = forge;
  const md = forge.md.sha256.create();
  md.update(data);
  const req = asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
    asn1.create(asn1.Class.UNIVERSAL, asn1.Type.INTEGER, false, asn1.integerToDer(1).getBytes()),
    asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
      asn1.create(asn1.Class.UNIVERSAL, asn1.Type.SEQUENCE, true, [
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OID, false, asn1.oidToDer(forge.oids.sha256).getBytes()),
        asn1.create(asn1.Class.UNIVERSAL, asn1.Type.NULL, false, ''),
      ]),
      asn1.create(asn1.Class.UNIVERSAL, asn1.Type.OCTETSTRING, false, md.digest().getBytes()),
    ]),
    asn1.create(asn1.Class.UNIVERSAL, asn1.Type.BOOLEAN, false, '1'),
  ]);
  return Uint8Array.from(asn1.toDer(req).getBytes(), (c) => c.charCodeAt(0));
}

// Hand-built DER for the edge cases.
const tlv = (tag, ...parts) => {
  const body = parts.flatMap((p) => [...p]);
  const len = body.length < 0x80 ? [body.length] : [0x81, body.length];
  return Uint8Array.from([tag, ...len, ...body]);
};
const SHA256 = Uint8Array.from([0x60, 0x86, 0x48, 0x01, 0x65, 0x03, 0x04, 0x02, 0x01]);
const SHA1 = Uint8Array.from([0x2b, 0x0e, 0x03, 0x02, 0x1a]);
const int = (...b) => tlv(0x02, Uint8Array.from(b));
const imprint = (oid = SHA256, len = 32, withNull = true) =>
  tlv(0x30, tlv(0x30, tlv(0x06, oid), ...(withNull ? [tlv(0x05)] : [])), tlv(0x04, new Uint8Array(len).fill(7)));
const req = (...parts) => tlv(0x30, int(1), ...parts);

const goodTsr = Uint8Array.from([0x30, 0x03, 0x02, 0x01, 0x00]);

function upstreamOk(body = goodTsr, init = {}) {
  const calls = [];
  const fn = async (url, opts) => {
    calls.push({ url, opts });
    return new Response(body, {
      status: init.status ?? 200,
      headers: { 'Content-Type': init.type ?? 'application/timestamp-reply' },
    });
  };
  fn.calls = calls;
  return fn;
}

function post(body, { origin = ORIGIN, target = TSA_URLS[0], type = 'application/timestamp-query', query, method = 'POST', path = '' } = {}) {
  const url = new URL(path || RELAY);
  if (query !== undefined) url.search = query;
  else url.searchParams.set('url', target);
  const headers = new Headers();
  if (origin) headers.set('Origin', origin);
  if (type) headers.set('Content-Type', type);
  headers.set('Cookie', 'session=secret');
  return new Request(url, { method, headers, body: method === 'POST' ? body : undefined });
}

test('the TSA list matches BentoPDF\'s presets', () => {
  const src = readFileSync(new URL('../../../src/js/config/timestamp-tsa.ts', import.meta.url), 'utf8');
  const presets = [...src.matchAll(/url:\s*'([^']+)'/g)].map((m) => m[1]);
  assert.deepEqual([...TSA_URLS].sort(), presets.sort());
});

test('accepts the exact request the PDF signer sends, and only forwards it', async () => {
  const body = signerRequest();
  assert.equal(body.at(-1), 0x31, 'same certReq byte as the real signer');
  assert.ok(isTimeStampReq(body));
  const upstream = upstreamOk();
  const res = await handle(post(body), ENV, upstream);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Access-Control-Allow-Origin'), ORIGIN);
  assert.equal(res.headers.get('Content-Type'), 'application/timestamp-reply');
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), goodTsr);
  assert.equal(upstream.calls.length, 1);
  const { url, opts } = upstream.calls[0];
  assert.equal(url, TSA_URLS[0]);
  assert.equal(opts.redirect, 'manual');
  assert.deepEqual(Object.keys(opts.headers), ['Content-Type'], 'no cookies or other headers are passed on');
  assert.deepEqual(new Uint8Array(opts.body), body);
});

test('answers the CORS preflight only for the site', async () => {
  const pre = new Request(`${RELAY}?url=${encodeURIComponent(TSA_URLS[1])}`, { method: 'OPTIONS', headers: { Origin: ORIGIN } });
  const res = await handle(pre, ENV, upstreamOk());
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('Access-Control-Allow-Methods'), 'POST');
  const other = new Request(RELAY, { method: 'OPTIONS', headers: { Origin: 'https://evil.example' } });
  assert.equal((await handle(other, ENV, upstreamOk())).status, 403);
});

test('accepts every preset TSA, and nonce / sha384 / sha512 forms', async () => {
  for (const target of TSA_URLS) {
    assert.equal((await handle(post(signerRequest(), { target }), ENV, upstreamOk())).status, 200, target);
  }
  for (const body of [
    req(imprint(), int(0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08), tlv(0x01, Uint8Array.of(0xff))),
    req(imprint(Uint8Array.from([...SHA256.slice(0, 8), 0x02]), 48)),
    req(imprint(Uint8Array.from([...SHA256.slice(0, 8), 0x03]), 64, false)),
  ]) {
    assert.ok(isTimeStampReq(body), Buffer.from(body).toString('hex'));
  }
});

const refusals = [
  ['no Origin header', () => post(signerRequest(), { origin: null }), 403],
  ['another site', () => post(signerRequest(), { origin: 'https://evil.example' }), 403],
  ['look-alike origin', () => post(signerRequest(), { origin: 'https://rishabhjain08.github.io.evil.example' }), 403],
  ['GET with data in the address', () => post(null, { method: 'GET', query: '?url=' + encodeURIComponent(TSA_URLS[0]) + '&d=secret' }), 405],
  ['GET', () => post(null, { method: 'GET' }), 405],
  ['other path', () => post(signerRequest(), { path: RELAY + 'x' }), 404],
  ['an address that is not a TSA', () => post(signerRequest(), { target: 'https://evil.example/collect' }), 403],
  ['TSA address with extra path', () => post(signerRequest(), { target: TSA_URLS[0] + '/x' }), 403],
  ['TSA address with a query', () => post(signerRequest(), { target: TSA_URLS[3] + '?d=secret' }), 403],
  ['TSA address with userinfo', () => post(signerRequest(), { target: 'http://secret@timestamp.digicert.com' }), 403],
  ['extra parameter', () => post(signerRequest(), { query: '?url=' + encodeURIComponent(TSA_URLS[0]) + '&d=secret' }), 400],
  ['no parameter', () => post(signerRequest(), { query: '' }), 400],
  ['wrong content type', () => post(signerRequest(), { type: 'text/plain' }), 415],
  ['no content type', () => post(signerRequest(), { type: null }), 415],
  ['large body', () => post(new Uint8Array(4096)), 413],
  ['empty body', () => post(new Uint8Array(0)), 400],
  ['arbitrary bytes', () => post(new TextEncoder().encode('{"file":"secret"}')), 400],
  ['trailing bytes', () => post(Uint8Array.from([...signerRequest(), 0x00])), 400],
  ['SHA-1', () => post(req(imprint(SHA1, 20))), 400],
  ['digest of the wrong length', () => post(req(imprint(SHA256, 40))), 400],
  ['version 2', () => post(tlv(0x30, int(2), imprint())), 400],
  ['reqPolicy (could carry data)', () => post(req(imprint(), tlv(0x06, Uint8Array.of(0x2a, 0x03)))), 400],
  ['long nonce (could carry data)', () => post(req(imprint(), int(...new Array(40).fill(1)))), 400],
  ['extensions (could carry data)', () => post(req(imprint(), tlv(0xa0, tlv(0x30)))), 400],
  ['certReq longer than one byte', () => post(req(imprint(), tlv(0x01, Uint8Array.of(0xff, 0xff)))), 400],
  ['certReq before nonce', () => post(req(imprint(), tlv(0x01, Uint8Array.of(0xff)), int(1))), 400],
  ['NULL parameters with content', () => post(req(tlv(0x30, tlv(0x30, tlv(0x06, SHA256), tlv(0x05, Uint8Array.of(1))), tlv(0x04, new Uint8Array(32))))), 400],
];

for (const [name, make, status] of refusals) {
  test(`refuses: ${name}`, async () => {
    const upstream = upstreamOk();
    const res = await handle(make(), ENV, upstream);
    assert.equal(res.status, status);
    assert.equal(upstream.calls.length, 0, 'nothing is sent to any TSA');
    assert.equal((await res.arrayBuffer()).byteLength, 0, 'a refusal has no body');
  });
}

test('passes on nothing unless the TSA gave a real timestamp reply', async () => {
  const cases = [
    upstreamOk(goodTsr, { status: 302 }),
    upstreamOk(goodTsr, { status: 500 }),
    upstreamOk(goodTsr, { type: 'text/html' }),
    upstreamOk(new Uint8Array(MAX_REPLY_BYTES + 1).fill(0x30)),
    upstreamOk(new TextEncoder().encode('<html>')),
    Object.assign(async () => { throw new Error('down'); }, { calls: [] }),
  ];
  for (const upstream of cases) {
    const res = await handle(post(signerRequest()), ENV, upstream);
    assert.equal(res.status, 502);
    assert.equal((await res.arrayBuffer()).byteLength, 0);
  }
});

test('the default export never throws and keeps nothing', async () => {
  const { default: worker } = await import('../../relay/tsa-relay.mjs');
  const res = await worker.fetch(new Request(RELAY, { method: 'POST', headers: { Origin: ORIGIN } }), ENV);
  assert.equal(res.status, 400);
  const src = readFileSync(new URL('../../relay/tsa-relay.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /console\.|caches\.|\.put\(|KV|env\.[A-Z_]+\.(get|put)/, 'the relay neither logs nor stores');
  const toml = readFileSync(new URL('../../relay/wrangler.toml', import.meta.url), 'utf8');
  assert.match(toml, /\[observability\]\s*\nenabled = false/);
});
