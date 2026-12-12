// File Tools timestamp relay (Cloudflare Worker).
//
// Browsers cannot talk to RFC 3161 timestamp authorities (TSA) directly: the
// TSAs do not send CORS headers, and most only answer over plain http. This
// worker passes ONE kind of message between the File Tools site and a fixed
// list of TSAs, and refuses everything else.
//
// What it accepts, and nothing more:
//   - POST from the File Tools site (Origin header must match ALLOWED_ORIGINS);
//   - to `/?url=<one of the TSA addresses below, exactly>`;
//   - Content-Type application/timestamp-query;
//   - a body of at most MAX_REQUEST_BYTES that is a well-formed RFC 3161
//     TimeStampReq: version 1, a SHA-256/384/512 fingerprint of the right
//     length, an optional short nonce, an optional certReq flag. Nothing else.
//
// What it never does: forward to any other address, follow redirects, keep or
// log anything, or pass on cookies or other headers. The reply is passed back
// only if the TSA answered 200 with a timestamp reply of reasonable size.
//
// The fingerprint cannot be turned back into the document, and the TSA signs
// its answer, so this relay can neither read the user's file nor forge a
// timestamp. See PRIVACY-HARDENING.md, "Timestamp relay".

// Same list as BentoPDF's TIMESTAMP_TSA_PRESETS (src/js/config/timestamp-tsa.ts).
// site/tests/relay/tsa-relay.test.mjs fails if the two drift apart.
export const TSA_URLS = Object.freeze([
  'http://timestamp.digicert.com',
  'http://timestamp.sectigo.com',
  'http://ts.ssl.com',
  'https://freetsa.org/tsr',
  'http://tsa.mesign.com',
]);

export const DEFAULT_ALLOWED_ORIGINS = Object.freeze(['https://rishabhjain08.github.io']);
export const MAX_REQUEST_BYTES = 256;
export const MAX_REPLY_BYTES = 64 * 1024;
const UPSTREAM_TIMEOUT_MS = 15000;

// DER-encoded OIDs (content bytes only) and their digest lengths.
const HASHES = new Map([
  ['608648016503040201', 32], // sha256 2.16.840.1.101.3.4.2.1
  ['608648016503040202', 48], // sha384 2.16.840.1.101.3.4.2.2
  ['608648016503040203', 64], // sha512 2.16.840.1.101.3.4.2.3
]);
const MAX_NONCE_BYTES = 16;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** Reads one DER TLV at `pos`. Only short-form and 1-byte long-form lengths (enough for <= 255 bytes). */
function readTlv(buf, pos, end) {
  if (pos + 2 > end) return null;
  const tag = buf[pos];
  let len = buf[pos + 1];
  let start = pos + 2;
  if (len === 0x81) {
    if (pos + 3 > end) return null;
    len = buf[pos + 2];
    if (len < 0x80) return null; // not minimal DER
    start = pos + 3;
  } else if (len > 0x80) {
    return null; // longer lengths are never needed for a valid request this small
  } else if (len === 0x80) {
    return null; // indefinite length is not DER
  }
  const next = start + len;
  if (next > end) return null;
  return { tag, start, end: next, len };
}

/**
 * True only for a well-formed TimeStampReq of the shape PDF signers send:
 *
 *   SEQUENCE {
 *     INTEGER 1,
 *     SEQUENCE { SEQUENCE { OID sha256|sha384|sha512 [, NULL] }, OCTET STRING digest },
 *     [ OID reqPolicy ]   -- not accepted: no signer used here sends one
 *     [ INTEGER nonce ]   -- at most MAX_NONCE_BYTES
 *     [ BOOLEAN certReq ]
 *   }
 *
 * Extensions and trailing bytes are refused.
 */
export function isTimeStampReq(buf) {
  if (!(buf instanceof Uint8Array) || buf.length === 0 || buf.length > MAX_REQUEST_BYTES) return false;
  const outer = readTlv(buf, 0, buf.length);
  if (!outer || outer.tag !== 0x30 || outer.end !== buf.length) return false;

  // version INTEGER 1
  const version = readTlv(buf, outer.start, outer.end);
  if (!version || version.tag !== 0x02 || version.len !== 1 || buf[version.start] !== 1) return false;

  // messageImprint
  const imprint = readTlv(buf, version.end, outer.end);
  if (!imprint || imprint.tag !== 0x30) return false;
  const alg = readTlv(buf, imprint.start, imprint.end);
  if (!alg || alg.tag !== 0x30) return false;
  const oid = readTlv(buf, alg.start, alg.end);
  if (!oid || oid.tag !== 0x06) return false;
  const digestLength = HASHES.get(hex(buf.subarray(oid.start, oid.end)));
  if (!digestLength) return false;
  if (oid.end !== alg.end) {
    const params = readTlv(buf, oid.end, alg.end);
    if (!params || params.tag !== 0x05 || params.len !== 0 || params.end !== alg.end) return false;
  }
  const digest = readTlv(buf, alg.end, imprint.end);
  if (!digest || digest.tag !== 0x04 || digest.len !== digestLength || digest.end !== imprint.end) return false;

  // optional nonce, then optional certReq, in that order, nothing else
  let pos = imprint.end;
  if (pos < outer.end && buf[pos] === 0x02) {
    const nonce = readTlv(buf, pos, outer.end);
    if (!nonce || nonce.len === 0 || nonce.len > MAX_NONCE_BYTES) return false;
    pos = nonce.end;
  }
  if (pos < outer.end && buf[pos] === 0x01) {
    const certReq = readTlv(buf, pos, outer.end);
    // One byte. zgapdfsigner (BentoPDF's signer) writes 0x31 for true; TSAs
    // read any non-zero byte as true. A single flag byte cannot carry data.
    if (!certReq || certReq.len !== 1) return false;
    pos = certReq.end;
  }
  return pos === outer.end;
}

function allowedOrigins(env) {
  const configured = typeof env?.ALLOWED_ORIGINS === 'string' ? env.ALLOWED_ORIGINS : '';
  const list = configured.split(',').map((s) => s.trim()).filter(Boolean);
  return list.length ? list : DEFAULT_ALLOWED_ORIGINS;
}

function baseHeaders(origin) {
  const h = new Headers({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    Vary: 'Origin',
  });
  if (origin) h.set('Access-Control-Allow-Origin', origin);
  return h;
}

function refuse(status, origin) {
  // No details: a refusal says nothing about why, so the relay cannot be used
  // to probe anything.
  return new Response(null, { status, headers: baseHeaders(origin) });
}

/** Reads at most `limit` bytes of the body; returns null if it is longer. */
async function readLimited(stream, limit) {
  if (!stream) return new Uint8Array(0);
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const c of chunks) {
    out.set(c, off);
    off += c.byteLength;
  }
  return out;
}

export async function handle(request, env = {}, upstreamFetch = fetch) {
  const origin = request.headers.get('Origin');
  const allowed = allowedOrigins(env);
  if (!origin || !allowed.includes(origin)) return refuse(403, null);

  const url = new URL(request.url);
  if (url.pathname !== '/') return refuse(404, origin);

  if (request.method === 'OPTIONS') {
    const h = baseHeaders(origin);
    h.set('Access-Control-Allow-Methods', 'POST');
    h.set('Access-Control-Allow-Headers', 'Content-Type');
    h.set('Access-Control-Max-Age', '600');
    return new Response(null, { status: 204, headers: h });
  }
  if (request.method !== 'POST') return refuse(405, origin);

  // Exactly one parameter, `url`, naming one of the TSAs exactly.
  const params = [...url.searchParams.keys()];
  if (params.length !== 1 || params[0] !== 'url') return refuse(400, origin);
  const target = url.searchParams.get('url');
  if (!TSA_URLS.includes(target)) return refuse(403, origin);

  const type = (request.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/timestamp-query') return refuse(415, origin);

  const declared = Number(request.headers.get('Content-Length') || '0');
  if (declared > MAX_REQUEST_BYTES) return refuse(413, origin);
  const body = await readLimited(request.body, MAX_REQUEST_BYTES);
  if (!body) return refuse(413, origin);
  if (!isTimeStampReq(body)) return refuse(400, origin);

  let upstream;
  try {
    upstream = await upstreamFetch(target, {
      method: 'POST',
      headers: { 'Content-Type': 'application/timestamp-query' },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
  } catch {
    return refuse(502, origin);
  }
  const replyType = (upstream.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase();
  if (upstream.status !== 200 || replyType !== 'application/timestamp-reply') {
    await upstream.body?.cancel().catch(() => {});
    return refuse(502, origin);
  }
  const reply = await readLimited(upstream.body, MAX_REPLY_BYTES);
  if (!reply || reply.length === 0 || reply[0] !== 0x30) return refuse(502, origin);

  const h = baseHeaders(origin);
  h.set('Content-Type', 'application/timestamp-reply');
  return new Response(reply, { status: 200, headers: h });
}

export default {
  async fetch(request, env) {
    try {
      return await handle(request, env);
    } catch {
      return refuse(500, null);
    }
  },
};
