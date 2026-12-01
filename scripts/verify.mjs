// Confere se tudo que o app precisa está em disco. Rode ANTES de levar o projeto para o ambiente sem rede: npm run verify.
// Sai com código 1 se faltar algo obrigatório (modelos "full" ausentes são só avisos).
import { existsSync, statSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS, DTYPE_SUFFIX } from '../public/js/config.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public');
let bad = 0;
const ok = (m) => console.log(`  ✔ ${m}`);
const fail = (m) => { bad++; console.log(`  ✖ ${m}`); };

console.log('Bibliotecas (public/vendor)');
for (const f of [
  'transformers/transformers.min.js', 'ort/ort-wasm-simd-threaded.asyncify.mjs', 'ort/ort-wasm-simd-threaded.asyncify.wasm',
  'tesseract/tesseract.min.js', 'tesseract/worker.min.js', 'tesseract/lang/por.traineddata.gz', 'tesseract/lang/eng.traineddata.gz',
  'pdfjs/pdf.min.mjs', 'pdfjs/pdf.worker.min.mjs', 'marked/marked.esm.js', 'dompurify/purify.es.mjs', 'minisearch/index.js', 'idb-keyval/index.js',
]) existsSync(resolve(root, 'vendor', f)) ? ok(f) : fail(`${f} — rode "npm run setup"`);
readdirSync(resolve(root, 'vendor/tesseract/core')).some((f) => f.endsWith('.wasm')) ? ok('tesseract/core/*.wasm') : fail('tesseract core ausente');

console.log('\nModelos (public/models)');
for (const [key, m] of Object.entries(MODELS)) {
  const dir = resolve(root, 'models', m.repo);
  const missing = [];
  if (!existsSync(resolve(dir, 'config.json'))) missing.push('config.json');
  for (const c of m.components) {
    const dt = typeof m.dtype === 'string' ? m.dtype : m.dtype[c];
    const f = resolve(dir, 'onnx', `${c}${DTYPE_SUFFIX[dt]}.onnx`);
    if (!existsSync(f) || statSync(f).size < 1e5) missing.push(`onnx/${c}${DTYPE_SUFFIX[dt]}.onnx`);
  }
  if (!missing.length) ok(`${key} — ${m.label}`);
  else (m.tier === 'full' ? console.log(`  ○ ${key} (opcional) ausente: ${missing.join(', ')}`) : fail(`${key} ausente: ${missing.join(', ')} — rode "npm run models"`));
}
console.log(bad ? `\n✖ ${bad} problema(s).` : '\n✔ Tudo pronto para operar offline.');
process.exit(bad ? 1 : 0);
