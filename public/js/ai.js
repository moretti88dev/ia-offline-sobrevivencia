// CAMADA DE IA DO NAVEGADOR (modo leve): tudo que usa modelos via Transformers.js + ONNX Runtime Web.
//
// Organização do arquivo (cada bloco = uma capacidade):
//   1) Chat (LLM)        chat(), stopGeneration()
//   2) Multimodal        askImage() (imagem->texto), transcribe() (áudio->texto)
//   3) Tradução          translate() com NLLB-200
//   4) Visão             zeroShot(), imageEmbedding(), detectObjects()
//   5) Embeddings        embedTexts() (busca semântica)
//
// Regra de ouro: as abas (public/js/tabs/*) NUNCA usam o Transformers.js direto; chamam as funções daqui.
// Assim a configuração offline e o cache de modelos ficam num só lugar.
import * as T from '../vendor/transformers/transformers.min.js';
import { MODELS } from './config.js';

const { env, pipeline, TextStreamer, InterruptableStoppingCriteria, AutoProcessor, AutoModelForVision2Seq,
  CLIPVisionModelWithProjection, RawImage } = T;

// ---- Configuração offline: nenhuma requisição externa ----
// Configuração OFFLINE: proíbe baixar modelos da internet e manda procurar tudo em /models/ (servido pelo nosso servidor).
// Se um modelo não estiver em disco, dá erro em vez de tentar a rede.
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
// (a linha abaixo desliga o cache do navegador: os arquivos já estão no disco local, duplicar só gastaria espaço)
env.useBrowserCache = false; // os arquivos já estão em disco, evita duplicar no Cache Storage
env.backends.onnx.wasm.wasmPaths = {
  mjs: '/vendor/ort/ort-wasm-simd-threaded.asyncify.mjs',
  wasm: '/vendor/ort/ort-wasm-simd-threaded.asyncify.wasm',
};
if (self.crossOriginIsolated) env.backends.onnx.wasm.numThreads = Math.min(navigator.hardwareConcurrency || 4, 8);

export { RawImage };
// bus: canal de eventos. A IA avisa ("loading", "progress") e main.js mostra a barra de carregamento, sem acoplar os dois arquivos.
export const bus = new EventTarget();
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));

// ---- Dispositivo ----
let _device;
// Descobre se há WebGPU (GPU no navegador). Se não houver, usa WASM (CPU): mais lento, mas funciona em qualquer lugar.
export async function detectDevice() {
  if (_device) return _device;
  _device = 'wasm';
  try {
    if (navigator.gpu) {
      const adapter = await navigator.gpu.requestAdapter();
      if (adapter) _device = 'webgpu';
    }
  } catch { /* segue com wasm */ }
  return _device;
}

// ---- Progresso de carregamento ----
function progressCb(label) {
  return (p) => {
    if (p.status === 'progress' && p.total) emit('progress', { label, file: p.file, pct: (p.loaded / p.total) * 100 });
    else if (p.status === 'ready' || p.status === 'done') emit('progress', { label, done: true });
    else if (p.status === 'initiate') emit('progress', { label, file: p.file, pct: 0 });
  };
}

// ---- Cache de modelos carregados (carregamento sob demanda) ----
const cache = new Map();
// Cache de modelos carregados. Guardamos a PROMESSA (não o modelo): se duas abas pedirem o mesmo modelo ao mesmo tempo,
// o carregamento acontece uma vez só. Se falhar, a entrada é apagada para permitir nova tentativa.
async function load(key, factory) {
  if (!cache.has(key)) {
    emit('loading', { key, on: true });
    cache.set(key, factory().catch((e) => { cache.delete(key); throw e; }).finally(() => emit('loading', { key, on: false })));
  }
  return cache.get(key);
}
/** Tenta o dispositivo preferido e, se falhar, recai em WASM (CPU). */
// Tenta a GPU (WebGPU); se der erro, repete na CPU (WASM). O usuário não precisa saber.
async function withFallback(prefer, build) {
  try { return await build(prefer); }
  catch (e) {
    if (prefer === 'wasm') throw e;
    console.warn('WebGPU falhou, usando WASM:', e);
    return build('wasm');
  }
}
// Descarrega um modelo da memória (botão "Liberar RAM" na aba Sistema).
export async function release(key) {
  const p = cache.get(key);
  if (!p) return;
  cache.delete(key);
  try { const m = await p; await (m.dispose?.() ?? m.model?.dispose?.()); } catch { /* ignore */ }
}
export function loadedModels() { return [...cache.keys()]; }

// ---- Verifica quais modelos existem em disco ----
// Faz um pedido HEAD (só cabeçalho, barato) para saber quais modelos existem em disco.
export async function modelStatus() {
  const out = {};
  await Promise.all(Object.entries(MODELS).map(async ([key, m]) => {
    try {
      const r = await fetch(`/models/${m.repo}/config.json`, { method: 'HEAD' });
      out[key] = r.ok;
    } catch { out[key] = false; }
  }));
  return out;
}

// =====================================================================
// 1) CHAT (LLM) — temperature + topK, streaming, parar
// =====================================================================
export async function getLLM(key = 'llm') {
  const m = MODELS[key];
  return load(key, async () => {
    const device = await detectDevice();
    return withFallback(device, (dev) =>
      pipeline('text-generation', m.repo, { dtype: m.dtype, device: dev, progress_callback: progressCb(m.label) }));
  });
}

// Objeto que permite INTERROMPER a geração em andamento (botão Parar).
let llmStop = null;
export function stopGeneration() { llmStop?.interrupt(); }

/**
 * @param messages [{role, content}]
 * @param opts {temperature, topK, maxTokens, modelKey, onToken(textChunk, fullText)}
 */
// Gera uma resposta do LLM com streaming (token a token).
//   temperature  criatividade: 0 = sempre a resposta mais provável; alto = mais variada (e mais erros)
//   topK         a cada passo, sorteia só entre os K tokens mais prováveis
//   onToken      chamada a cada pedaço de texto, para a tela ir atualizando
export async function chat(messages, { temperature = 0.7, topK = 20, maxTokens = 512, modelKey = 'llm', onToken } = {}) {
  const gen = await getLLM(modelKey);
  llmStop = new InterruptableStoppingCriteria();
  let full = '';
  const streamer = new TextStreamer(gen.tokenizer, {
    skip_prompt: true,
    skip_special_tokens: true,
    callback_function: (t) => { full += t; onToken?.(t, full); },
  });
  // Com temperature ~0 desligamos a amostragem (do_sample=false): resposta determinística.
  const sample = temperature > 0.01;
  await gen(messages, {
    max_new_tokens: maxTokens,
    do_sample: sample,
    ...(sample ? { temperature, top_k: Math.max(1, Math.round(topK)) } : {}),
    // Penaliza repetição: modelos pequenos tendem a ficar em loop repetindo a mesma frase.
    repetition_penalty: 1.1,
    streamer,
    stopping_criteria: llmStop,
  });
  return full.trim();
}

// =====================================================================
// 2) MULTIMODAL — imagem → texto (SmolVLM) e áudio → texto (Whisper)
// =====================================================================
// VLM = modelo de visão+linguagem (SmolVLM). Precisa de DOIS objetos: o processor (prepara a imagem/texto) e o model.
async function getVLM() {
  const m = MODELS.vlm;
  return load('vlm', async () => {
    const processor = await AutoProcessor.from_pretrained(m.repo);
    const device = await detectDevice();
    const model = await withFallback(device, (dev) =>
      AutoModelForVision2Seq.from_pretrained(m.repo, { dtype: m.dtype, device: dev, progress_callback: progressCb(m.label) }));
    return { processor, model, dispose: () => model.dispose() };
  });
}

/** Descreve/responde sobre uma imagem. `image` pode ser Blob/File ou RawImage. */
export async function askImage(image, prompt, { maxTokens = 400, highRes = false, onToken } = {}) {
  const { processor, model } = await getVLM();
  const img = image instanceof RawImage ? image : await RawImage.fromBlob(image);
  const messages = [{ role: 'user', content: [{ type: 'image' }, { type: 'text', text: prompt }] }];
  const text = processor.apply_chat_template(messages, { add_generation_prompt: true });
  const inputs = await processor(text, [img], { do_image_splitting: highRes });
  let full = '';
  const stop = (llmStop = new InterruptableStoppingCriteria());
  const streamer = new TextStreamer(processor.tokenizer, {
    skip_prompt: true, skip_special_tokens: true,
    callback_function: (t) => { full += t; onToken?.(t, full); },
  });
  await model.generate({ ...inputs, max_new_tokens: maxTokens, do_sample: false, streamer, stopping_criteria: stop });
  return full.trim();
}

export async function getASR(key = 'asr') {
  const m = MODELS[key];
  return load(key, () => pipeline('automatic-speech-recognition', m.repo, {
    dtype: m.dtype, device: 'wasm', progress_callback: progressCb(m.label),
  }));
}

/** Decodifica um Blob/File de áudio para Float32 mono 16 kHz. */
// O Whisper espera áudio mono (1 canal) a 16 kHz. Aqui convertemos qualquer arquivo/gravação para esse formato.
export async function decodeAudio(blob) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer());
    if (buf.numberOfChannels === 1) return buf.getChannelData(0);
    const a = buf.getChannelData(0), b = buf.getChannelData(1), mono = new Float32Array(a.length);
    for (let i = 0; i < a.length; i++) mono[i] = (a[i] + b[i]) / 2;
    return mono;
  } finally { ctx.close(); }
}

// Áudio -> texto (Whisper). chunk_length_s divide áudios longos em janelas de 30 s, com sobreposição (stride) para não cortar palavras.
export async function transcribe(blob, { language = 'portuguese', modelKey = 'asr' } = {}) {
  const asr = await getASR(modelKey);
  const audio = await decodeAudio(blob);
  const out = await asr(audio, { language, task: 'transcribe', chunk_length_s: 30, stride_length_s: 5 });
  return out.text.trim();
}

// =====================================================================
// TRADUÇÃO offline — NLLB-200 (um único modelo, 200 idiomas)
// =====================================================================
// Idiomas do tradutor. A chave é o código do NLLB (ex.: por_Latn); "whisper" é o nome do mesmo idioma para o reconhecimento de voz.
export const LANGS = {
  por_Latn: { name: 'Português', whisper: 'portuguese' },
  eng_Latn: { name: 'Inglês', whisper: 'english' },
  spa_Latn: { name: 'Espanhol', whisper: 'spanish' },
  fra_Latn: { name: 'Francês', whisper: 'french' },
  deu_Latn: { name: 'Alemão', whisper: 'german' },
  ita_Latn: { name: 'Italiano', whisper: 'italian' },
  rus_Cyrl: { name: 'Russo', whisper: 'russian' },
  ukr_Cyrl: { name: 'Ucraniano', whisper: 'ukrainian' },
  arb_Arab: { name: 'Árabe', whisper: 'arabic' },
  zho_Hans: { name: 'Chinês (simplif.)', whisper: 'chinese' },
  jpn_Jpan: { name: 'Japonês', whisper: 'japanese' },
  kor_Hang: { name: 'Coreano', whisper: 'korean' },
  hin_Deva: { name: 'Hindi', whisper: 'hindi' },
  tur_Latn: { name: 'Turco', whisper: 'turkish' },
  swh_Latn: { name: 'Suaíli', whisper: 'swahili' },
  pol_Latn: { name: 'Polonês', whisper: 'polish' },
  nld_Latn: { name: 'Holandês', whisper: 'dutch' },
  heb_Hebr: { name: 'Hebraico', whisper: 'hebrew' },
  fas_Arab: { name: 'Persa', whisper: 'persian' },
  vie_Latn: { name: 'Vietnamita', whisper: 'vietnamese' },
};

export async function getTranslator() {
  const m = MODELS.nllb;
  return load('nllb', () => pipeline('translation', m.repo, {
    dtype: m.dtype, device: 'wasm', progress_callback: progressCb(m.label),
  }));
}

/** Divide o texto em trechos curtos (por linha/frase) para o NLLB, que é treinado em frases. */
function splitForMT(text, max = 350) {
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) { out.push(''); continue; }
    let cur = '';
    for (const s of line.split(/(?<=[.!?;:。！？])\s+/)) {
      if (cur && (cur + ' ' + s).length > max) { out.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) out.push(cur);
  }
  return out;
}

/** Traduz texto (qualquer tamanho). onProgress(parcial, i, n) é chamado a cada trecho. */
export async function translate(text, src, tgt, { onProgress } = {}) {
  if (src === tgt) return text;
  const tr = await getTranslator();
  const parts = splitForMT(text), res = [];
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) { res.push(''); continue; }
    const [r] = await tr(parts[i], { src_lang: src, tgt_lang: tgt, max_new_tokens: 400, num_beams: 2, no_repeat_ngram_size: 4 });
    res.push(r.translation_text.trim());
    onProgress?.(res.join('\n'), i + 1, parts.length);
  }
  return res.join('\n');
}

// =====================================================================
// 3) VISÃO — CLIP (zero-shot + embeddings) e DETR (objetos)
// =====================================================================
export async function getZeroShot() {
  const m = MODELS.clip;
  return load('clip-zs', () => pipeline('zero-shot-image-classification', m.repo, {
    dtype: m.dtype, device: 'wasm', progress_callback: progressCb(m.label),
  }));
}

/** Classifica `image` (RawImage/Blob/URL) entre `labels`. Retorna [{label, score}] ordenado. */
export async function zeroShot(image, labels, template = '{}') {
  const clf = await getZeroShot();
  const input = image instanceof Blob ? await RawImage.fromBlob(image) : image;
  return clf(input, labels, { hypothesis_template: template });
}

async function getClipVision() {
  const m = MODELS.clip;
  return load('clip-vis', async () => {
    const processor = await AutoProcessor.from_pretrained(m.repo);
    const model = await CLIPVisionModelWithProjection.from_pretrained(m.repo, {
      dtype: m.dtype, device: 'wasm', progress_callback: progressCb(m.label),
    });
    return { processor, model, dispose: () => model.dispose() };
  });
}

/** Vetor (normalizado) da imagem — base da detecção de anomalias "few-shot". */
// Embedding = a imagem transformada em uma lista de números que representa seu "significado". Imagens parecidas têm vetores parecidos.
export async function imageEmbedding(image) {
  const { processor, model } = await getClipVision();
  const img = image instanceof Blob ? await RawImage.fromBlob(image) : image;
  const { image_embeds } = await model(await processor(img));
  const v = Array.from(image_embeds.data);
  const n = Math.hypot(...v) || 1;
  return v.map((x) => x / n);
}

export async function getDetector() {
  const m = MODELS.detr;
  return load('detr', () => pipeline('object-detection', m.repo, {
    dtype: m.dtype, device: 'wasm', progress_callback: progressCb(m.label),
  }));
}

/** [{label, score, box:{xmin,ymin,xmax,ymax}}] */
export async function detectObjects(image, threshold = 0.6) {
  const det = await getDetector();
  const input = image instanceof Blob ? await RawImage.fromBlob(image) : image;
  return det(input, { threshold });
}

// =====================================================================
// 4) EMBEDDINGS de texto (busca semântica na base de conhecimento)
// =====================================================================
export async function getEmbedder() {
  const m = MODELS.embed;
  return load('embed', () => pipeline('feature-extraction', m.repo, {
    dtype: m.dtype, device: 'wasm', progress_callback: progressCb(m.label),
  }));
}

/** kind: 'query' | 'passage' (exigido pelo E5). */
// O modelo E5 exige o prefixo "query: " ou "passage: " no texto; por isso o parâmetro kind.
export async function embedTexts(texts, kind = 'passage') {
  const ext = await getEmbedder();
  const out = await ext(texts.map((t) => `${kind}: ${t}`), { pooling: 'mean', normalize: true });
  return out.tolist();
}
