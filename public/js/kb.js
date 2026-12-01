// BASE DE CONHECIMENTO LOCAL (usada pelo RAG do chat e pela aba Conhecimento).
//
// RAG = Retrieval-Augmented Generation: antes de perguntar ao modelo, BUSCAMOS trechos relevantes e os entregamos junto
// com a pergunta. Isso reduz invenções, pois o modelo responde com base no texto recuperado.
//
// Busca HÍBRIDA, combinando dois métodos:
//   - lexical (MiniSearch): acha palavras parecidas; rápido, ótimo para termos exatos
//   - semântica (embeddings E5): acha o SENTIDO ("alguém se queima" encontra "Queimaduras")
//   As duas listas são fundidas por RRF (Reciprocal Rank Fusion).
//
// Armazenamento: guias embutidos em public/data/survival-kb.json; documentos do usuário e embeddings ficam no IndexedDB.
import MiniSearch from '../vendor/minisearch/index.js';
import { get, set } from '../vendor/idb-keyval/index.js';
import { embedTexts } from './ai.js';

// Remove acentos e põe em minúsculas, para "água" e "agua" serem a mesma palavra na busca.
const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Stopwords: palavras comuns que não ajudam a busca.
const STOP = new Set('de da do das dos a o as os e em um uma para por com que se na no nas nos ao como mais ou sem sobre'.split(' '));

let builtin = [];
let custom = [];
let chunks = [];
let mini = null;
// Mapa trechoId -> vetor. Ele é salvo no IndexedDB para não recalcular a cada abertura.
let embeddings = new Map(); // chunkId -> number[]
let semanticReady = false;

// Hash simples do texto: se o texto de um trecho mudar, o embedding antigo deixa de valer.
const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

// Quebra um documento em trechos de ~700 caracteres (por parágrafo/frase). Trechos pequenos => resultados de busca mais precisos.
function chunkDoc(doc, max = 700) {
  const paras = doc.text.split(/\n{2,}|(?<=[.!?])\s+(?=[A-ZÀ-Ú0-9])/).map((p) => p.trim()).filter(Boolean);
  const out = [];
  let cur = '';
  for (const p of paras) {
    if ((cur + ' ' + p).length > max && cur) { out.push(cur); cur = p; } else cur = cur ? `${cur} ${p}` : p;
  }
  if (cur) out.push(cur);
  return out.map((text, i) => ({ id: `${doc.id}#${i}`, docId: doc.id, title: doc.title, tags: (doc.tags || []).join(' '), text, custom: !!doc.custom }));
}

// Reconstrói o índice lexical. boost: acertar no título vale 3x, nas tags 2x.
function rebuild() {
  chunks = [...builtin, ...custom].flatMap((d) => chunkDoc(d));
  mini = new MiniSearch({
    fields: ['title', 'tags', 'text'],
    storeFields: ['docId', 'title', 'text', 'custom'],
    idField: 'id',
    processTerm: (t) => { const x = strip(t); return x.length < 2 || STOP.has(x) ? null : x; },
    searchOptions: { prefix: true, fuzzy: 0.2, boost: { title: 3, tags: 2 }, combineWith: 'OR' },
  });
  mini.addAll(chunks);
}

export async function init() {
  builtin = await (await fetch('/data/survival-kb.json')).json();
  try { custom = (await get('kb:custom')) || []; } catch { custom = []; }
  rebuild();
  try {
    const cached = (await get('kb:emb')) || {};
    for (const c of chunks) { const e = cached[`${c.id}:${hash(c.text)}`]; if (e) embeddings.set(c.id, e); }
  } catch { /* sem cache */ }
  semanticReady = chunks.length > 0 && chunks.every((c) => embeddings.has(c.id));
}

export const docs = () => [...builtin.map((d) => ({ ...d, custom: false })), ...custom.map((d) => ({ ...d, custom: true }))];
export const stats = () => ({ docs: builtin.length + custom.length, chunks: chunks.length, embedded: embeddings.size, semanticReady });

/** Gera embeddings que faltam (precisa do modelo E5 em disco). */
// Calcula embeddings dos trechos em lotes de 8 (o que dá progresso na tela) e guarda no IndexedDB. É lento só na primeira vez.
export async function buildSemanticIndex(onProgress) {
  const missing = chunks.filter((c) => !embeddings.has(c.id));
  for (let i = 0; i < missing.length; i += 8) {
    const batch = missing.slice(i, i + 8);
    const vecs = await embedTexts(batch.map((c) => `${c.title}. ${c.text}`), 'passage');
    batch.forEach((c, j) => embeddings.set(c.id, vecs[j]));
    onProgress?.(Math.min(i + 8, missing.length), missing.length);
  }
  const cache = {};
  for (const c of chunks) cache[`${c.id}:${hash(c.text)}`] = embeddings.get(c.id);
  try { await set('kb:emb', cache); } catch { /* ignore */ }
  semanticReady = true;
}

// Os vetores já vêm normalizados, então o produto escalar é igual à similaridade do cosseno.
const dot = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };

/** Retorna [{id, docId, title, text, score}] */
// Busca híbrida. RRF: cada método gera um ranking e cada item ganha 1/(60+posição) em cada um; somamos as pontuações.
// Itens bem colocados nos DOIS rankings sobem ao topo, sem precisar comparar notas de escalas diferentes. 60 é a constante padrão do RRF.
export async function search(query, k = 3) {
  const lexical = mini.search(query).slice(0, 20);
  const rank = new Map();
  lexical.forEach((r, i) => rank.set(r.id, (rank.get(r.id) || 0) + 1 / (60 + i)));
  if (semanticReady) {
    try {
      const [qv] = await embedTexts([query], 'query');
      chunks
        .map((c) => ({ id: c.id, s: dot(qv, embeddings.get(c.id)) }))
        .sort((a, b) => b.s - a.s).slice(0, 20)
        .forEach((r, i) => rank.set(r.id, (rank.get(r.id) || 0) + 1 / (60 + i)));
    } catch (e) { console.warn('Busca semântica indisponível:', e); }
  }
  const byId = new Map(chunks.map((c) => [c.id, c]));
  return [...rank.entries()].sort((a, b) => b[1] - a[1]).slice(0, k).map(([id, score]) => ({ ...byId.get(id), score }));
}

export async function addDoc({ title, text, tags = [] }) {
  const doc = { id: `custom-${Date.now().toString(36)}`, title: title.trim() || 'Sem título', text: text.trim(), tags, custom: true };
  custom.push(doc);
  await set('kb:custom', custom);
  rebuild();
  semanticReady = false;
  return doc;
}

export async function removeDoc(id) {
  custom = custom.filter((d) => d.id !== id);
  await set('kb:custom', custom);
  for (const key of [...embeddings.keys()]) if (key.startsWith(`${id}#`)) embeddings.delete(key);
  rebuild();
}

/** Extrai texto de .txt/.md/.pdf */
export async function readFileText(file) {
  if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
    const pdfjs = await import('../vendor/pdfjs/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = '/vendor/pdfjs/pdf.worker.min.mjs';
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
    const pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const content = await (await pdf.getPage(i)).getTextContent();
      pages.push(content.items.map((it) => it.str).join(' '));
    }
    return pages.join('\n\n');
  }
  return file.text();
}
