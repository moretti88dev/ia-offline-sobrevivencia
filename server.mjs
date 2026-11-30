// Servidor estático local, sem dependências. Funciona 100% offline.
// Uso: node server.mjs [--port=8080] [--host=127.0.0.1]   (use --host=0.0.0.0 para abrir a outros aparelhos da rede local)
import { createServer } from 'node:http';
import { createReadStream, statSync, existsSync } from 'node:fs';
import { resolve, extname, normalize, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), 'public');
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3) || d;
const port = Number(arg('port', process.env.PORT || 8080));
const host = arg('host', '127.0.0.1');

// CSP enviada como cabeçalho: bloqueia QUALQUER requisição para fora da própria origem (garantia de operação offline).
const CSP = [
  "default-src 'self'", "script-src 'self' 'wasm-unsafe-eval' blob:", "worker-src 'self' blob:",
  "connect-src 'self' blob: data:", "img-src 'self' blob: data:", "media-src 'self' blob: data:",
  "style-src 'self' 'unsafe-inline'", "object-src 'none'", "base-uri 'none'", "form-action 'none'",
].join('; ');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.wasm': 'application/wasm',
  '.onnx': 'application/octet-stream', '.gz': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
};

createServer((req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (pathname.endsWith('/')) pathname += 'index.html';
    const file = normalize(resolve(root, '.' + pathname));
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end('403'); return; }
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404'); return; }

    const { size, mtimeMs } = statSync(file);
    const headers = {
      'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'ETag': `"${size}-${Math.floor(mtimeMs)}"`,
      // Isolamento de origem: habilita SharedArrayBuffer => WASM multi-thread (mais rápido)
      'Content-Security-Policy': CSP,
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': pathname.startsWith('/models/') || pathname.startsWith('/vendor/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (req.headers['if-none-match'] === headers.ETag) { res.writeHead(304, headers).end(); return; }

    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (range) {
      let start = range[1] === '' ? Math.max(size - Number(range[2]), 0) : Number(range[1]);
      let end = range[1] === '' || range[2] === '' ? size - 1 : Math.min(Number(range[2]), size - 1);
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end(); return; }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return void res.end();
      createReadStream(file, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { ...headers, 'Content-Length': size });
    if (req.method === 'HEAD') return void res.end();
    createReadStream(file).pipe(res);
  } catch (e) {
    res.writeHead(500).end(String(e.message));
  }
}).listen(port, host, () => {
  console.log(`\n  IA Offline · Sobrevivência\n  → http://${host === '0.0.0.0' ? 'localhost' : host}:${port}\n  (Ctrl+C para encerrar)\n`);
});
