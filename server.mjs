// Servidor estático local, sem dependências. Funciona 100% offline.
// Uso: node server.mjs [--port=8080] [--host=127.0.0.1]   (use --host=0.0.0.0 para abrir a outros aparelhos da rede local)
import { createServer, request as httpRequest } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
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

// ---------------------------------------------------------------------
// Camada GPU: este servidor inicia/para o llama-server (CUDA) e faz proxy de /gpu/* para ele,
// mantendo tudo na mesma origem (a CSP continua bloqueando conexões externas).
// ---------------------------------------------------------------------
const projectRoot = dirname(root);
const llamaExe = resolve(projectRoot, 'gpu/bin/llama-server.exe');
const gpuDir = resolve(projectRoot, 'gpu/models');
const { GPU } = await import('./public/js/config.js');
let llama = null; // { key, child, port, log }

const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
const sameOrigin = (req) => !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;
const json = (res, code, obj) => res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(obj));
const readBody = (req) => new Promise((ok, bad) => {
  let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e5) { req.destroy(); bad(new Error('corpo grande demais')); } });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(e); } });
});

function gpuInfo() {
  try {
    const out = execFileSync('nvidia-smi', ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits'], { timeout: 4000 }).toString().trim().split('\n')[0].split(',').map((s) => s.trim());
    return { name: out[0], totalMB: Number(out[1]), usedMB: Number(out[2]) };
  } catch { return null; }
}

function stopLlama() {
  if (!llama) return;
  const { child } = llama; llama = null;
  try { child.kill(); } catch { /* já encerrado */ }
}
process.on('exit', stopLlama);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopLlama(); process.exit(0); });

async function startLlama(key) {
  const m = GPU.models[key];
  if (!m) throw new Error('modelo desconhecido');
  const modelFile = resolve(gpuDir, m.file);
  if (!existsSync(llamaExe)) throw new Error('llama.cpp não instalado — rode "npm run gpu:setup"');
  if (!existsSync(modelFile)) throw new Error(`modelo ausente (${m.file}) — rode "npm run gpu:setup"`);
  if (llama?.key === key) return;
  stopLlama();
  const a = ['-m', modelFile, '-c', String(m.ctx), '-ngl', '99', '-fa', 'on', '--host', '127.0.0.1', '--port', String(GPU.port), '--jinja', '--no-webui'];
  if (m.kvq8) a.push('-ctk', 'q8_0', '-ctv', 'q8_0');
  const log = [];
  const child = spawn(llamaExe, a, { cwd: dirname(llamaExe), windowsHide: true });
  const keep = (d) => { log.push(...d.toString().split('\n')); if (log.length > 60) log.splice(0, log.length - 60); };
  child.stdout.on('data', keep); child.stderr.on('data', keep);
  const state = { key, child, log, exited: false };
  child.on('exit', (code) => { state.exited = code ?? true; if (llama === state) llama = null; });
  llama = state;
  for (let i = 0; i < 240; i++) { // até ~2 min (carregar 9 GB do disco)
    if (state.exited) throw new Error('llama-server encerrou: ' + log.filter((l) => /error|fail|cuda|out of memory/i.test(l)).slice(-3).join(' | '));
    try { if ((await fetch(`http://127.0.0.1:${GPU.port}/health`)).ok) return; } catch { /* ainda subindo */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  stopLlama();
  throw new Error('tempo esgotado ao carregar o modelo na GPU');
}

async function handleGpu(req, res, pathname) {
  if (pathname === '/api/gpu/status') {
    const models = Object.fromEntries(Object.entries(GPU.models).map(([k, m]) => {
      const f = resolve(gpuDir, m.file);
      return [k, { present: existsSync(f) && statSync(f).size > 1e8 }];
    }));
    return json(res, 200, { installed: existsSync(llamaExe), gpu: gpuInfo(), running: llama && !llama.exited ? llama.key : null, models });
  }
  if (pathname === '/api/gpu/start' || pathname === '/api/gpu/stop') {
    if (req.method !== 'POST' || !isLoopback(req) || !sameOrigin(req)) return json(res, 403, { error: 'permitido apenas neste computador' });
    try {
      if (pathname.endsWith('stop')) { stopLlama(); return json(res, 200, { ok: true }); }
      const { model } = await readBody(req);
      await startLlama(model);
      return json(res, 200, { ok: true, running: model });
    } catch (e) { return json(res, 500, { error: e.message }); }
  }
  if (pathname === '/gpu/v1/chat/completions') { // proxy com streaming
    if (!llama || llama.exited) return json(res, 503, { error: 'Nenhum modelo carregado na GPU' });
    if (req.method !== 'POST' || !sameOrigin(req)) return json(res, 403, { error: 'origem não permitida' });
    const up = httpRequest({ host: '127.0.0.1', port: GPU.port, path: '/v1/chat/completions', method: 'POST', headers: { 'Content-Type': 'application/json' } }, (r) => {
      res.writeHead(r.statusCode, { 'Content-Type': r.headers['content-type'] || 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
      r.pipe(res);
    });
    up.on('error', (e) => { if (!res.headersSent) json(res, 502, { error: e.message }); else res.end(); });
    res.on('close', () => up.destroy()); // cliente parou => cancela a geração
    req.pipe(up);
    return;
  }
  return json(res, 404, { error: 'não encontrado' });
}

createServer((req, res) => {
  try {
    let pathname = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (pathname.startsWith('/api/gpu/') || pathname.startsWith('/gpu/')) { handleGpu(req, res, pathname).catch((e) => json(res, 500, { error: e.message })); return; }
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
