// The File Tools timestamp relay: the ONLY outside address the site may
// contact, and only for the "Timestamp PDF" tool.
//
// Empty: Timestamp PDF stays switched off and the site contacts nothing.
// Set:   the relay's origin is added to the CSP's connect-src and to the
//        service worker's allow-list, and the tool is switched on. The service
//        worker lets through only small POST timestamp requests to it (see
//        sw.js); the relay itself (site/relay/tsa-relay.mjs) accepts only a
//        well-formed RFC 3161 request for one of TSA_URLS.
//
// Fill in the address that .github/workflows/deploy-relay.yml prints after it
// deploys the worker, e.g. 'https://file-tools-tsa-relay.<name>.workers.dev'.
export const TSA_RELAY_URL = 'https://file-tools-tsa-relay.poarish.workers.dev';

export { TSA_URLS } from '../relay/tsa-relay.mjs';

/**
 * The relay's origin, or '' when no relay is configured. Throws on a malformed
 * value. FILE_TOOLS_TSA_RELAY_URL overrides the value above for local testing;
 * build, scan and audit read it the same way.
 */
export function relayOrigin(value = process.env.FILE_TOOLS_TSA_RELAY_URL ?? TSA_RELAY_URL) {
  if (!value) return '';
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error(`TSA_RELAY_URL must be a plain https:// origin, got ${value}`);
  }
  return url.origin;
}
