// Copia as bibliotecas JS/WASM de node_modules para public/vendor.
// Por quê? O navegador não pode importar de node_modules, e não usamos CDN (o app precisa funcionar sem internet).
// Rode com: npm run setup  (depois de npm install).
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => resolve(root, 'node_modules', p);
const out = (p) => resolve(root, 'public/vendor', p);

const copies = [
  // Transformers.js (LLM, VLM, Whisper, CLIP, DETR, embeddings)
  ['@huggingface/transformers/dist/transformers.min.js', 'transformers/transformers.min.js'],
  // ONNX Runtime Web (WASM + WebGPU)
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs', 'ort/ort-wasm-simd-threaded.asyncify.mjs'],
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', 'ort/ort-wasm-simd-threaded.asyncify.wasm'],
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.mjs', 'ort/ort-wasm-simd-threaded.mjs'],
  ['onnxruntime-web/dist/ort-wasm-simd-threaded.wasm', 'ort/ort-wasm-simd-threaded.wasm'],
  // Tesseract.js (OCR)
  ['tesseract.js/dist/tesseract.min.js', 'tesseract/tesseract.min.js'],
  ['tesseract.js/dist/worker.min.js', 'tesseract/worker.min.js'],
  ['@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz', 'tesseract/lang/por.traineddata.gz'],
  ['@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'tesseract/lang/eng.traineddata.gz'],
  // PDF.js (importar manuais em PDF)
  ['pdfjs-dist/build/pdf.min.mjs', 'pdfjs/pdf.min.mjs'],
  ['pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs/pdf.worker.min.mjs'],
  // Utilitários
  ['marked/lib/marked.esm.js', 'marked/marked.esm.js'],
  ['dompurify/dist/purify.es.mjs', 'dompurify/purify.es.mjs'],
  ['idb-keyval/dist/index.js', 'idb-keyval/index.js'],
];
const dirs = [
  ['tesseract.js-core', 'tesseract/core', (f) => /^tesseract-core.*\.(js|wasm)$/.test(f)],
  ['minisearch/dist/es', 'minisearch', (f) => f.endsWith('.js')],
];

let n = 0;
for (const [src, dst] of copies) {
  mkdirSync(dirname(out(dst)), { recursive: true });
  cpSync(nm(src), out(dst));
  n++;
}
for (const [srcDir, dstDir, filter] of dirs) {
  mkdirSync(out(dstDir), { recursive: true });
  for (const f of readdirSync(nm(srcDir)).filter(filter)) {
    cpSync(nm(`${srcDir}/${f}`), out(`${dstDir}/${f}`));
    n++;
  }
}
console.log(`✔ ${n} arquivos copiados para public/vendor`);
