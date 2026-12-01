// Baixa o llama.cpp (build CUDA) e os modelos GGUF da camada GPU para ./gpu  (precisa de internet UMA vez).
// Uso: node scripts/setup-gpu.mjs [--all] [--only=sec,coder] [--no-bin]
// Retomável: arquivos completos são pulados. Usa curl (certificados do sistema) e tar (já vêm no Windows 10/11).
import { existsSync, mkdirSync, statSync, renameSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { GPU } from '../public/js/config.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const binDir = resolve(root, 'gpu/bin'), modelDir = resolve(root, 'gpu/models');
const args = process.argv.slice(2);
const all = args.includes('--all');
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const curl = (a, opts = {}) => execFileSync('curl', ['-sSL', '--fail', '--retry', '5', '--retry-delay', '2', ...a], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'inherit'], ...opts });

function fetchFile(url, dest, label) {
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = dest + '.part';
  console.log(`  ↓ ${label}`);
  // -C - retoma downloads interrompidos; --progress-bar mostra o andamento
  execFileSync('curl', ['-L', '--fail', '--retry', '5', '--retry-delay', '2', '-C', '-', '--progress-bar', '-o', tmp, url], { stdio: 'inherit' });
  renameSync(tmp, dest);
}

if (!args.includes('--no-bin')) {
  console.log(`\n▶ llama.cpp ${GPU.llamaTag} (CUDA 12.4)`);
  if (existsSync(resolve(binDir, 'llama-server.exe'))) console.log('  ok (já instalado)');
  else {
    const base = `https://github.com/ggml-org/llama.cpp/releases/download/${GPU.llamaTag}`;
    for (const name of [`llama-${GPU.llamaTag}-bin-win-cuda-12.4-x64.zip`, 'cudart-llama-bin-win-cuda-12.4-x64.zip']) {
      const zip = resolve(root, 'gpu', name);
      if (!existsSync(zip)) fetchFile(`${base}/${name}`, zip, name);
      mkdirSync(binDir, { recursive: true });
      execFileSync(process.platform === 'win32' ? resolve(process.env.SystemRoot || 'C:/Windows', 'System32/tar.exe') : 'unzip', process.platform === 'win32' ? ['-xf', zip, '-C', binDir] : ['-oq', zip, '-d', binDir], { stdio: 'inherit' }); // bsdtar do Windows lê .zip (o tar do Git Bash não)
      rmSync(zip);
    }
    console.log('  instalado em gpu/bin');
  }
}

let failed = 0;
for (const [key, m] of Object.entries(GPU.models)) {
  if (only.length ? !only.includes(key) : m.tier === 'extra' && !all) continue;
  const dest = resolve(modelDir, m.file);
  console.log(`\n▶ ${key}: ${m.label}  (~${m.gb} GB)`);
  try {
    const url = `https://huggingface.co/${m.repo}/resolve/main/${m.file}`;
    const size = Number(/content-length:\s*(\d+)/i.exec(curl(['-I', url]).toString().split('\r\n\r\n').filter(Boolean).pop())?.[1] || 0);
    if (existsSync(dest) && size && statSync(dest).size === size) { console.log('  ok (já existe)'); continue; }
    fetchFile(url, dest, m.file);
  } catch (e) { failed++; console.log(`  ✖ falhou: ${e.message}`); }
}
console.log(failed ? `\n✖ ${failed} falha(s); rode de novo para retomar.` : '\n✔ Camada GPU pronta. Inicie com "node server.mjs" e abra a aba “Cyber · GPU”.');
process.exit(failed ? 1 : 0);
