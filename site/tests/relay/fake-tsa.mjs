// A throw-away RFC 3161 timestamp authority for tests, built with the openssl
// command line tool. It makes its own test-only keys in a temporary folder,
// so the audit can check the whole timestamp flow without contacting anyone.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

let dir;

function openssl(args, cwd) {
  execFileSync('openssl', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
}

function setUp() {
  if (dir) return dir;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'file-tools-fake-tsa-'));
  fs.writeFileSync(
    path.join(dir, 'tsa.cnf'),
    `[ tsa ]
default_tsa = tsa_config
[ tsa_config ]
dir = .
serial = ./serial
signer_digest = sha256
default_policy = 1.2.3.4.1
digests = sha256, sha384, sha512
accuracy = secs:1
ordering = no
tsa_name = no
ess_cert_id_chain = no
ess_cert_id_alg = sha256
[ v3_tsa ]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, timeStamping
`
  );
  fs.writeFileSync(path.join(dir, 'serial'), '01\n');
  const subj = (cn) => ['-subj', `/CN=${cn}/O=File Tools test only`];
  openssl(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', ...subj('Test CA')], dir);
  openssl(['req', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'tsa.key', '-out', 'tsa.csr', ...subj('Test TSA')], dir);
  openssl(['x509', '-req', '-in', 'tsa.csr', '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-out', 'tsa.crt', '-days', '2', '-extfile', 'tsa.cnf', '-extensions', 'v3_tsa'], dir);
  return dir;
}

/** Signs a timestamp request (DER bytes) and returns the reply (DER bytes). */
export function fakeTsaReply(query) {
  const d = setUp();
  const name = `q-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  fs.writeFileSync(path.join(d, `${name}.tsq`), query);
  openssl(['ts', '-reply', '-config', 'tsa.cnf', '-queryfile', `${name}.tsq`, '-signer', 'tsa.crt', '-inkey', 'tsa.key', '-chain', 'ca.crt', '-out', `${name}.tsr`], d);
  const reply = fs.readFileSync(path.join(d, `${name}.tsr`));
  fs.rmSync(path.join(d, `${name}.tsq`));
  fs.rmSync(path.join(d, `${name}.tsr`));
  return new Uint8Array(reply);
}

/** An upstream for the relay's handle(): answers like a real TSA would. */
export async function fakeTsaFetch(_url, init) {
  return new Response(fakeTsaReply(new Uint8Array(init.body)), {
    status: 200,
    headers: { 'Content-Type': 'application/timestamp-reply' },
  });
}
