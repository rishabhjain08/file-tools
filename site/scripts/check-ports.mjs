#!/usr/bin/env node
// Reports upstream files we ported code from that changed since we last
// reviewed them (see site/upstream/ports.mjs). Exit code 1 if any changed,
// so the update workflow can flag it; nothing is changed automatically.
//
//   node site/scripts/check-ports.mjs
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORTS, UPSTREAMS } from '../upstream/ports.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const upstreamPath = (port) => {
  const prefix = UPSTREAMS[port.upstream].prefix;
  return prefix ? path.posix.relative(prefix, port.source) : port.source;
};

let changed = 0;
for (const port of PORTS) {
  const file = path.join(root, port.source);
  if (!fs.existsSync(file)) {
    changed++;
    console.log(`MOVED OR DELETED upstream: ${port.source}\n  our port: ${port.portedTo}\n  Find where it went in ${port.upstream} and update site/upstream/ports.mjs.`);
    continue;
  }
  const sha = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (sha === port.sha256) {
    console.log(`unchanged: ${port.source}`);
    continue;
  }
  changed++;
  console.log(
    [
      `CHANGED upstream: ${port.source}`,
      `  our port: ${port.portedTo} (${port.what})`,
      // Upstream commits keep their own paths (without the vendor/ prefix).
      `  see the change: git diff ${port.reviewedAt} ${UPSTREAMS[port.upstream].remote}/${UPSTREAMS[port.upstream].branch} -- ${upstreamPath(port)}`,
      `  after review, set sha256 in site/upstream/ports.mjs to ${sha}`,
    ].join('\n')
  );
}
if (changed) {
  console.log(`\n${changed} ported file(s) need a look. The site keeps working with our current port until you change it.`);
  process.exit(1);
}
console.log('All ported upstream code is unchanged.');
