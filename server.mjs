// SERVIDOR LOCAL (Node.js puro, sem dependências).
//
// Faz 3 coisas:
//   1) Serve os arquivos da pasta public/ (HTML, JS, modelos, bibliotecas).
//   2) Envia cabeçalhos de segurança (CSP, COOP/COEP) que garantem o funcionamento 100% offline.
//   3) Controla a camada GPU: inicia/para o llama-server (llama.cpp) e repassa as requisições de /gpu/* para ele.
//
// Uso: node server.mjs [--port=8080] [--host=127.0.0.1]
//      (--host=0.0.0.0 abre o app para outros aparelhos da rede local; as rotas de iniciar/parar a GPU continuam só locais)
import { createServer, request as httpRequest } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { createReadStream, statSync, existsSync } from 'node:fs';
import { resolve, extname, normalize, sep, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// Pasta pública: o navegador só consegue baixar arquivos que estão dentro dela.
const root = resolve(dirname(fileURLToPath(import.meta.url)), 'public');
// Lê argumentos do tipo --port=9000. Se não vier, usa o valor padrão d.
const arg = (k, d) => (process.argv.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3) || d;
const port = Number(arg('port', process.env.PORT || 8080));
const host = arg('host', '127.0.0.1');

// CSP enviada como cabeçalho: bloqueia QUALQUER requisição para fora da própria origem (garantia de operação offline).
// CSP (Content-Security-Policy): o navegador RECUSA qualquer conexão para fora desta origem.
// Por isso o app não vaza dados nem depende de CDN, mesmo que algum código tente chamar a internet.
// 'wasm-unsafe-eval' é necessário para o WebAssembly dos modelos; blob: para workers criados em tempo de execução.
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
// Importa a configuração dos modelos GPU (a mesma usada pelo navegador e pelos scripts: uma única fonte da verdade).
const { GPU } = await import('./public/js/config.js');
// Estado do processo llama-server em execução: { key (modelo), child (processo), log (últimas linhas), exited }. null = nada carregado.
let llama = null; // { key, child, port, log }

// Só aceita quem está no MESMO computador. Protege as rotas que iniciam processos.
const isLoopback = (req) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
// Bloqueia requisições vindas de OUTRA página aberta no navegador (defesa contra CSRF). Sem Origin = chamada direta (curl), permitida.
const sameOrigin = (req) => !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;
const json = (res, code, obj) => res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }).end(JSON.stringify(obj));
// Lê o corpo JSON de um POST, com limite de 100 KB para não estourar a memória.
const readBody = (req) => new Promise((ok, bad) => {
  let b = ''; req.on('data', (c) => { b += c; if (b.length > 1e5) { req.destroy(); bad(new Error('corpo grande demais')); } });
  req.on('end', () => { try { ok(b ? JSON.parse(b) : {}); } catch (e) { bad(e); } });
});

// Pergunta ao nvidia-smi o nome da placa e a VRAM. Devolve null se não houver GPU NVIDIA / driver.
function gpuInfo() {
  try {
    const out = execFileSync('nvidia-smi', ['--query-gpu=name,memory.total,memory.used', '--format=csv,noheader,nounits'], { timeout: 4000 }).toString().trim().split('\n')[0].split(',').map((s) => s.trim());
    return { name: out[0], totalMB: Number(out[1]), usedMB: Number(out[2]) };
  } catch { return null; }
}

// Encerra o llama-server (libera a VRAM). Também é chamado ao fechar o servidor, para não deixar processo órfão.
function stopLlama() {
  if (!llama) return;
  const { child } = llama; llama = null;
  try { child.kill(); } catch { /* já encerrado */ }
}
process.on('exit', stopLlama);
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopLlama(); process.exit(0); });

// Sobe o llama-server com o modelo escolhido e espera ele ficar pronto (endpoint /health).
// Flags principais:
//   -c            tamanho do contexto (quantos tokens ele lembra); maior = mais VRAM
//   -ngl 99       joga TODAS as camadas na GPU (o que dá a velocidade)
//   -fa on        flash attention: menos memória e mais rápido
//   -ctk/-ctv q8_0  comprime o cache de contexto (usado no modelo de 14B para caber em 12 GB)
//   --jinja       usa o template de chat do próprio modelo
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

// Rotas da camada GPU:
//   GET  /api/gpu/status            quais modelos existem, qual está carregado, uso da VRAM
//   POST /api/gpu/start {model}     carrega um modelo (só local)
//   POST /api/gpu/stop              descarrega (só local)
//   POST /gpu/v1/chat/completions   proxy para o llama-server (API compatível com OpenAI, com streaming SSE)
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
  // O proxy só repassa; não guarda nada. Mantém o navegador falando só com a própria origem, então a CSP continua valendo.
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
    // Proteção contra path traversal: bloqueia pedidos como /../../segredo.txt que sairiam da pasta public.
    if (file !== root && !file.startsWith(root + sep)) { res.writeHead(403).end('403'); return; }
    if (!existsSync(file) || !statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }).end('404'); return; }

    const { size, mtimeMs } = statSync(file);
    const headers = {
      'Content-Type': MIME[extname(file).toLowerCase()] || 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      // ETag + Cache-Control: o navegador não rebaixa arquivos grandes (modelos) que não mudaram.
      'ETag': `"${size}-${Math.floor(mtimeMs)}"`,
      // Isolamento de origem: habilita SharedArrayBuffer => WASM multi-thread (mais rápido)
      'Content-Security-Policy': CSP,
      // COOP + COEP ativam o isolamento de origem, que libera SharedArrayBuffer => WASM com várias threads.
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': pathname.startsWith('/models/') || pathname.startsWith('/vendor/') ? 'public, max-age=31536000, immutable' : 'no-cache',
    };
    if (req.headers['if-none-match'] === headers.ETag) { res.writeHead(304, headers).end(); return; }

    // Suporte a Range (download parcial): o runtime de IA lê modelos grandes em pedaços.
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
