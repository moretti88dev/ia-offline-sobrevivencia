// Gera os pacotes de release em ./dist (Windows x64, portátil: não precisa instalar Node).
// Uso: node scripts/release.mjs [--no-gpu] [--no-models]
//
// Pacotes gerados (todos extraem para a pasta "ia-offline/"; extraia TODOS na mesma pasta):
//   ia-offline-app-win64-vX.zip          app + bibliotecas + node.exe portátil
//   ia-offline-modelos-base-vX.zip       Qwen 0.5B + Gemma 3 1B
//   ia-offline-modelos-visao-voz-vX.zip  SmolVLM, CLIP, DETR, E5, Whisper
//   ia-offline-modelos-traducao-NC-vX.zip NLLB-200 (licença CC-BY-NC: SOMENTE uso não comercial)
//   ia-offline-gpu-runtime-win64-vX.zip  llama.cpp CUDA (modelos GGUF NÃO vão: passam de 2 GB; use npm run gpu:setup)
//   SHA256SUMS.txt
// Cada arquivo fica abaixo de 2 GB, o limite de um asset de Release do GitHub.
import { existsSync, mkdirSync, rmSync, readdirSync, statSync, linkSync, copyFileSync, writeFileSync, createReadStream, readFileSync } from 'node:fs';
import { resolve, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

if (process.platform !== 'win32') { console.error('Este script de empacotamento é para Windows (usa tar.exe e node.exe).'); process.exit(1); }

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist'), stage = resolve(dist, 'stage');
const args = process.argv.slice(2);
const version = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8')).version;
const TOP = 'ia-offline'; // pasta raiz dentro de todos os zips
const TAR = resolve(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe'); // bsdtar do Windows cria .zip

// Hard link (instantâneo, não duplica espaço); se não der (outro volume), copia.
function put(src, dest) {
  mkdirSync(dirname(dest), { recursive: true });
  try { linkSync(src, dest); } catch { copyFileSync(src, dest); }
}
function putTree(srcDir, destDir, skip = () => false) {
  for (const e of readdirSync(srcDir, { withFileTypes: true })) {
    const s = join(srcDir, e.name), d = join(destDir, e.name);
    if (skip(s)) continue;
    e.isDirectory() ? putTree(s, d, skip) : put(s, d);
  }
}

function zip(name, paths) { // paths: pastas/arquivos relativos ao stage (já dentro de ia-offline/)
  const out = resolve(dist, name);
  rmSync(out, { force: true });
  console.log(`▶ ${name}`);
  execFileSync(TAR, ['-a', '-c', '-f', out, '-C', stage, ...paths], { stdio: 'inherit' });
  const gb = statSync(out).size / 2 ** 30;
  console.log(`  ${(statSync(out).size / 1e6).toFixed(0)} MB`);
  if (gb >= 2) throw new Error(`${name} passa de 2 GiB: o GitHub recusaria o upload`);
  return out;
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
const made = [];

// ---------- 1) App ----------
{
  const app = resolve(stage, TOP);
  for (const f of ['server.mjs', 'package.json', 'iniciar.bat', 'README.md', 'NOTICE-LICENCAS.md']) put(resolve(root, f), resolve(app, f));
  putTree(resolve(root, 'docs'), resolve(app, 'docs'));
  putTree(resolve(root, 'scripts'), resolve(app, 'scripts'));
  putTree(resolve(root, 'public'), resolve(app, 'public'), (p) => relative(resolve(root, 'public'), p).replace(/\\/g, '/').startsWith('models'));
  if (!existsSync(resolve(root, 'public/vendor/transformers/transformers.min.js'))) throw new Error('public/vendor ausente: rode "npm run setup" antes.');
  // Cópia (não hard link): o node.exe em uso fica travado pelo Windows e não poderia ser apagado depois.
  mkdirSync(resolve(app, 'runtime'), { recursive: true });
  copyFileSync(process.execPath, resolve(app, 'runtime/node.exe'));
  writeFileSync(resolve(app, 'runtime/LEIA-ME.txt'),
    `node.exe é o Node.js ${process.version} (https://nodejs.org), licença MIT e de terceiros: https://github.com/nodejs/node/blob/main/LICENSE\r\nIncluído só para o app rodar sem instalar nada. Pode ser substituído por qualquer Node 18+ instalado.\r\n`);
  made.push(zip(`ia-offline-app-win64-v${version}.zip`, [`${TOP}/server.mjs`, `${TOP}/package.json`, `${TOP}/iniciar.bat`, `${TOP}/README.md`, `${TOP}/NOTICE-LICENCAS.md`, `${TOP}/docs`, `${TOP}/scripts`, `${TOP}/public`, `${TOP}/runtime`]));
}

// ---------- 2) Modelos do modo leve (agrupados em < 2 GB, com a licença NC isolada) ----------
if (!args.includes('--no-models')) {
  const M = 'public/models';
  const packs = {
    [`ia-offline-modelos-base-v${version}.zip`]: ['onnx-community/Qwen2.5-0.5B-Instruct', 'onnx-community/gemma-3-1b-it-ONNX-GQA'],
    [`ia-offline-modelos-visao-voz-v${version}.zip`]: ['HuggingFaceTB/SmolVLM-256M-Instruct', 'Xenova/clip-vit-base-patch32', 'Xenova/detr-resnet-50', 'Xenova/multilingual-e5-small', 'onnx-community/whisper-base', 'onnx-community/whisper-tiny'],
    [`ia-offline-modelos-traducao-NC-v${version}.zip`]: ['Xenova/nllb-200-distilled-600M'],
  };
  for (const [name, repos] of Object.entries(packs)) {
    const missing = repos.filter((r) => !existsSync(resolve(root, M, r)));
    if (missing.length) { console.warn(`⚠ ${name} ignorado: faltam ${missing.join(', ')} (rode npm run models:full)`); continue; }
    rmSync(stage, { recursive: true, force: true });
    for (const r of repos) putTree(resolve(root, M, r), resolve(stage, TOP, M, r), (p) => /\.part$/.test(p));
    made.push(zip(name, [`${TOP}/${M}`]));
  }
}

// ---------- 3) Runtime da GPU (llama.cpp + CUDA) ----------
if (!args.includes('--no-gpu')) {
  if (!existsSync(resolve(root, 'gpu/bin/llama-server.exe'))) console.warn('⚠ gpu/bin ausente: rode npm run gpu:setup (pacote GPU ignorado)');
  else {
    rmSync(stage, { recursive: true, force: true });
    putTree(resolve(root, 'gpu/bin'), resolve(stage, TOP, 'gpu/bin'));
    made.push(zip(`ia-offline-gpu-runtime-win64-v${version}.zip`, [`${TOP}/gpu`]));
  }
}
rmSync(stage, { recursive: true, force: true });

// ---------- 4) Checksums ----------
const sha = (f) => new Promise((ok, bad) => { const h = createHash('sha256'); createReadStream(f).on('data', (d) => h.update(d)).on('end', () => ok(h.digest('hex'))).on('error', bad); });
const lines = [];
for (const f of made) lines.push(`${await sha(f)}  ${f.split(/[\\/]/).pop()}`);
writeFileSync(resolve(dist, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
console.log('\n✔ Release v' + version + ' em ./dist\n' + lines.map((l) => '  ' + l).join('\n'));
