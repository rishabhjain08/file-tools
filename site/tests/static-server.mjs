// A small static file server that behaves like GitHub Pages for the audit:
// - serves the build output only under the site's base path (/file-tools/)
// - resolves /foo to foo.html and /dir/ to dir/index.html, as Pages does
// - answers unknown paths with 404.html and a 404 status
// - sends NO custom security headers (Pages cannot), so the audit sees the
//   same protection a real visitor gets: the meta-tag CSP and the service worker.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.xml': 'application/xml',
  '.pdf': 'application/pdf',
  '.gz': 'application/gzip',
  '.zip': 'application/zip',
  '.whl': 'application/zip',
  '.data': 'application/octet-stream',
  '.icc': 'application/vnd.iccprofile',
  '.webmanifest': 'application/manifest+json',
  '.bcmap': 'application/octet-stream',
  '.pfb': 'application/octet-stream',
};

function resolveFile(root, relPath) {
  const target = path.normalize(path.join(root, relPath));
  if (!target.startsWith(root)) return null;
  const candidates = relPath.endsWith('/')
    ? [path.join(target, 'index.html')]
    : [target, `${target}.html`];
  for (const candidate of candidates) {
    try {
      if (fs.statSync(candidate).isFile()) return { file: candidate };
    } catch {
      /* try next */
    }
  }
  try {
    if (fs.statSync(target).isDirectory()) return { redirect: `${relPath}/` };
  } catch {
    /* not found */
  }
  return null;
}

export function startStaticServer({ root, base = '/file-tools/', port = 0 }) {
  const absRoot = path.resolve(root);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    const send404 = () => {
      const notFound = path.join(absRoot, '404.html');
      res.writeHead(404, { 'Content-Type': MIME['.html'] });
      if (fs.existsSync(notFound)) fs.createReadStream(notFound).pipe(res);
      else res.end('Not found');
    };
    if (pathname === base.replace(/\/$/, '')) {
      res.writeHead(301, { Location: base }).end();
      return;
    }
    if (!pathname.startsWith(base)) return send404();
    const rel = pathname.slice(base.length - 1);
    const hit = resolveFile(absRoot, rel);
    if (!hit) return send404();
    if (hit.redirect) {
      res.writeHead(301, { Location: `${base.replace(/\/$/, '')}${hit.redirect}` }).end();
      return;
    }
    const ext = path.extname(hit.file).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': fs.statSync(hit.file).size,
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(hit.file).pipe(res);
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      const { port: actual } = server.address();
      resolve({
        server,
        origin: `http://127.0.0.1:${actual}`,
        url: `http://127.0.0.1:${actual}${base}`,
        close: () => new Promise((r) => server.close(r)),
      });
    });
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = process.argv[2] || 'dist';
  const port = Number(process.argv[3] || 4173);
  const { url } = await startStaticServer({ root, port });
  console.log(`Serving ${root} at ${url}`);
}
