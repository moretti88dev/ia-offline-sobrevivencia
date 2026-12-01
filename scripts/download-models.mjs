// Baixa os modelos do Hugging Face para public/models (precisa de internet UMA vez).
// Uso: node scripts/download-models.mjs [--full] [--only=llm,vlm]
// É retomável: arquivos completos são pulados e downloads parciais continuam de onde pararam.
// Usamos curl em vez de fetch do Node porque o fetch falha em redes com inspeção TLS (certificado do sistema não é usado).
import { existsSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from "node:child_process";
import { MODELS, DTYPE_SUFFIX } from '../public/js/config.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const full = args.includes('--full');
const only = (args.find((a) => a.startsWith('--only=')) || '').slice(7).split(',').filter(Boolean);
const KNOWN = /_(q4f16|q4|bnb4|fp16|int8|uint8|quantized)$/;

// Decide se um arquivo do repositório deve ser baixado: configs/tokenizers sempre; .onnx só do componente e do dtype configurados (evita baixar 10 variantes do mesmo modelo).
function wanted(model, path) {
  if (!path.startsWith('onnx/')) {
    return /\.(json|txt|model|jinja)$/.test(path) && !/^(README|\.git)/.test(path);
  }
  const name = path.slice(5).replace(/\.onnx(_data(_\d+)?)?$/, '');
  const m = name.match(KNOWN);
  const base = m ? name.slice(0, -m[0].length) : name;
  const suffix = m ? m[0] : '';
  if (!model.components.includes(base)) return false;
  const dt = typeof model.dtype === 'string' ? model.dtype : model.dtype[base];
  return suffix === DTYPE_SUFFIX[dt];
}

// curl usa o repositório de certificados do sistema (o fetch do Node 20 falha em redes com inspeção TLS) e retoma downloads.
function curl(args) {
  return execFileSync("curl", ["-sSL", "--fail", "--retry", "5", "--retry-delay", "2", ...args], { maxBuffer: 1 << 28 });
}

async function listFiles(repo) {
  const out = curl([`https://huggingface.co/api/models/${repo}/tree/main?recursive=1`]).toString();
  return JSON.parse(out).filter((f) => f.type === "file");
}

async function download(repo, file, dest) {
  if (existsSync(dest) && statSync(dest).size === file.size) return "ok (já existe)";
  mkdirSync(dirname(dest), { recursive: true });
  const tmp = dest + ".part";
  curl(["-C", "-", "-o", tmp, `https://huggingface.co/${repo}/resolve/main/${file.path}`]);
  renameSync(tmp, dest);
  return "baixado";
}

let failed = 0;
for (const [key, model] of Object.entries(MODELS)) {
  if (only.length ? !only.includes(key) : model.tier === 'full' && !full) continue;
  console.log(`\n▶ ${key}: ${model.label}  [${model.repo}]`);
  try {
    const files = (await listFiles(model.repo)).filter((f) => wanted(model, f.path));
    for (const f of files) {
      const dest = resolve(root, 'public/models', model.repo, f.path);
      process.stdout.write(`  ${f.path} (${(f.size / 1e6).toFixed(1)} MB) ... `);
      console.log(await download(model.repo, f, dest));
    }
  } catch (e) {
    failed++;
    console.error(`  ✖ ${e.message}`);
  }
}
console.log(failed ? `\n⚠ ${failed} modelo(s) com erro — rode novamente para retomar.` : '\n✔ Modelos prontos em public/models');
process.exit(failed ? 1 : 0);
