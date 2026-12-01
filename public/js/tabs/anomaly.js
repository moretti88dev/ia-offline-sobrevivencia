// ABA ANOMALIAS: 4 métodos complementares, todos locais. Cada um é uma função runX() que lê a tela, calcula e mostra o veredito.
//   diff     compara com uma foto de referência (pixels)                 -> vision.js, sem IA
//   normal   aprende o "normal" de várias fotos (CLIP por região)         -> estilo PatchCore
//   clip     compara com descrições em texto (zero-shot)                  -> CLIP
//   objects  detecta e conta objetos conhecidos                           -> DETR
// Importante: é um AUXÍLIO. Sempre confirme visualmente o resultado.
import { RawImage, zeroShot, imageEmbedding, detectObjects, askImage, chat } from '../ai.js';
import { blobToCanvas, canvasToBlob, pixelDiff, renderOverlay, drawBoxes, splitTiles, renderTileHeat } from '../vision.js';
import { $, el, bindDrop, cameraCapture, setBusy, toast, genParams } from '../ui.js';

const HELP = {
  diff: 'Compare uma foto de referência (estado normal) com a atual, do mesmo ponto de vista. Destaca o que mudou: objeto novo/ausente, dano, vazamento, intruso. Compensa diferenças de exposição.',
  normal: 'Envie várias fotos do estado NORMAL (de preferência 3 ou mais). O sistema aprende como regiões normais “se parecem” (embeddings CLIP por região) e marca regiões da foto atual que não se parecem com nenhuma. Não precisa do mesmo ângulo.',
  clip: 'Descreva em inglês o que é normal e o que é anormal. O CLIP compara a imagem (e cada região dela) com essas descrições, sem treino. Bom para fogo, fumaça, enchente, rachaduras, ferrugem, ferimentos.',
  objects: 'Lista e localiza objetos conhecidos (80 classes COCO: pessoas, veículos, animais, mochilas…). Útil para contar pessoas e achar itens fora de lugar.',
};

// Estado do módulo: refs = imagens de referência; test = imagem inspecionada; bank = "memória" do normal já calculada (cache).
let refs = [], test = null, last = null, bank = null;

const mode = () => document.querySelector('input[name=anom-mode]:checked').value;
const lines = (id) => $(id).value.split('\n').map((s) => s.trim()).filter(Boolean);

function thumbs(box, blobs) { box.replaceChildren(...blobs.map((b) => el('img', { src: URL.createObjectURL(b), alt: '' }))); }

function verdict(kind, text) {
  const v = $('#anom-verdict');
  v.hidden = false; v.className = `verdict ${kind}`; v.textContent = text;
}
function show(canvas) {
  const c = $('#anom-canvas');
  c.width = canvas.width; c.height = canvas.height;
  c.getContext('2d').drawImage(canvas, 0, 0);
  return canvasToBlob(canvas).then((b) => { last = { blob: b }; $('#anom-explain').disabled = false; });
}
const details = (t) => { $('#anom-details').textContent = t; };
const status = (t) => { $('#anom-details').textContent = t; };

// ---------------- 1) Comparação com referência ----------------
// MÉTODO 1: compara pixel a pixel (com compensação de exposição). Bom para câmera fixa: o que mudou entre antes e depois.
async function runDiff() {
  if (!refs[0]) throw new Error('Envie a imagem de referência.');
  const refC = await blobToCanvas(refs[0], 640);
  const testC = await blobToCanvas(test, 640, { w: refC.width, h: refC.height });
  const warnAspect = await (async () => { const a = await createImageBitmap(refs[0]), b = await createImageBitmap(test); const r = (a.width / a.height) / (b.width / b.height); a.close(); b.close(); return Math.abs(r - 1) > 0.1; })();
  const r = pixelDiff(refC, testC, {
    sensitivity: +$('#an-sens').value, blur: +$('#an-blur').value, minAreaPct: +$('#an-area').value,
  });
  const out = renderOverlay(testC, r);
  await show(out);
  const bad = r.scorePct > 0.5 && r.regions.length > 0;
  verdict(bad ? 'bad' : 'ok', bad ? `⚠ ANOMALIA: ${r.regions.length} região(ões) alterada(s) — ${r.scorePct.toFixed(1)}% da imagem` : '✔ Sem mudanças relevantes');
  details([
    warnAspect ? 'Aviso: as proporções das imagens diferem; a imagem de teste foi esticada para casar com a referência.' : '',
    `Limiar de diferença: ${(r.threshold * 100).toFixed(1)}%`,
    ...r.regions.slice(0, 8).map((g, i) => `#${i + 1}  ${g.w}×${g.h}px em (${g.x}, ${g.y})  — ${((g.area / (r.w * r.h)) * 100).toFixed(2)}%`),
  ].filter(Boolean).join('\n'));
}

// ---------------- 2) Aprender o "normal" (PatchCore leve com CLIP) ----------------
// Embeddings normalizados: produto escalar = similaridade. Distância = 1 - similaridade. nnDist = distância ao vizinho mais próximo no "banco do normal".
const cos = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * b[i]; return s; };
const nnDist = (v, vecs) => { let best = 2; for (const u of vecs) { const d = 1 - cos(v, u); if (d < best) best = d; } return best; };

async function tileEmbeds(canvas, g, label) {
  const tiles = splitTiles(canvas, g), vecs = [];
  for (let i = 0; i < tiles.length; i++) { status(`${label} ${i + 1}/${tiles.length}…`); vecs.push(await imageEmbedding(RawImage.fromCanvas(tiles[i].canvas))); }
  return { tiles, vecs };
}

// MÉTODO 2: cada região da foto vira um vetor; se ele não se parece com NENHUMA região das fotos normais, é suspeita.
// Calibração leave-one-image-out: cada foto normal é testada contra as outras; a maior distância vista define o limiar automático.
async function runNormal() {
  if (!refs.length) throw new Error('Envie ao menos uma imagem do estado normal.');
  const g = +$('#pc-grid').value, key = `${g}|${refs.map((b) => b.size + b.type).join(',')}`;
  if (!bank || bank.key !== key) {
    const perImage = [];
    for (let i = 0; i < refs.length; i++) perImage.push((await tileEmbeds(await blobToCanvas(refs[i], 448), g, `Aprendendo normal (imagem ${i + 1}/${refs.length}), região`)).vecs);
    bank = { key, perImage };
    if (refs.length >= 2) { // calibração leave-one-image-out
      let worst = 0;
      perImage.forEach((vecs, k) => {
        const others = perImage.filter((_, j) => j !== k).flat();
        vecs.forEach((v) => { worst = Math.max(worst, nnDist(v, others)); });
      });
      // O piso 0.1 evita limiar ~0 quando as fotos normais são quase idênticas (tudo viraria anomalia).
      bank.auto = Math.min(0.8, Math.max(0.1, worst * 1.15)); // piso: evita limiar ~0 quando as fotos normais são quase idênticas
      $('#pc-thr').value = bank.auto.toFixed(2); $('#pc-thr-v').textContent = bank.auto.toFixed(2);
      $('#pc-auto').textContent = `Limiar calibrado automaticamente com suas ${refs.length} imagens normais: ${bank.auto.toFixed(2)}.`;
    } else $('#pc-auto').textContent = 'Com 1 imagem normal não há calibração automática: ajuste o limiar manualmente (ou envie 2+ imagens).';
  }
  const thr = +$('#pc-thr').value, allVecs = bank.perImage.flat();
  const testC = await blobToCanvas(test, 448);
  const { tiles, vecs } = await tileEmbeds(testC, g, 'Inspecionando região');
  const scores = vecs.map((v) => nnDist(v, allVecs));
  await show(renderTileHeat(testC, tiles, scores, thr));
  const max = Math.max(...scores), n = scores.filter((s) => s >= thr).length;
  verdict(n ? 'bad' : 'ok', n ? `⚠ ANOMALIA em ${n} de ${tiles.length} regiões (máx. ${max.toFixed(2)} ≥ ${thr.toFixed(2)})` : `✔ Dentro do padrão normal (máx. ${max.toFixed(2)} < ${thr.toFixed(2)})`);
  details('Números nas regiões = distância ao “normal” aprendido (×100). Quanto maior, mais estranha a região.');
}

// ---------------- 3) CLIP semântico ----------------
// MÉTODO 3: o CLIP diz quão bem a imagem combina com cada frase. Somamos a probabilidade das frases marcadas como anormais.
async function runClip() {
  const normal = lines('#clip-normal'), anom = lines('#clip-anom');
  if (!normal.length || !anom.length) throw new Error('Informe descrições de normal e de anomalia.');
  const labels = [...normal, ...anom];
  const anomProb = (res) => res.filter((r) => anom.includes(r.label)).reduce((s, r) => s + r.score, 0);
  const thr = +$('#clip-thr').value, g = +$('#clip-grid').value;
  const testC = await blobToCanvas(test, 640);

  status('Analisando imagem inteira…');
  const global = await zeroShot(RawImage.fromCanvas(testC), labels, '{}');
  let scores = [], tiles = [];
  if (g > 1) {
    tiles = splitTiles(testC, g);
    for (let i = 0; i < tiles.length; i++) { status(`Varrendo região ${i + 1}/${tiles.length}…`); scores.push(anomProb(await zeroShot(RawImage.fromCanvas(tiles[i].canvas), labels, '{}'))); }
    await show(renderTileHeat(testC, tiles, scores, thr));
  } else await show(testC);
  const gp = anomProb(global), worstTile = scores.length ? Math.max(...scores) : 0, bad = gp >= thr || worstTile >= thr;
  verdict(bad ? 'bad' : 'ok', bad ? `⚠ POSSÍVEL ANOMALIA — global ${(gp * 100).toFixed(0)}%${scores.length ? `, pior região ${(worstTile * 100).toFixed(0)}%` : ''}` : `✔ Nada anormal detectado — global ${(gp * 100).toFixed(0)}%`);
  details(global.slice(0, 6).map((r) => `${(r.score * 100).toFixed(0).padStart(3)}%  ${anom.includes(r.label) ? '⚠' : ' '} ${r.label}`).join('\n'));
}

// ---------------- 4) Objetos ----------------
async function runObjects() {
  const testC = await blobToCanvas(test, 800);
  status('Detectando objetos…');
  const res = await detectObjects(await canvasToBlob(testC), +$('#obj-thr').value);
  const out = document.createElement('canvas');
  out.width = testC.width; out.height = testC.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(testC, 0, 0);
  drawBoxes(ctx, res.map((r) => ({ x: r.box.xmin, y: r.box.ymin, w: r.box.xmax - r.box.xmin, h: r.box.ymax - r.box.ymin })), '255,176,0',
    (_b, i) => `${res[i].label} ${(res[i].score * 100).toFixed(0)}%`);
  await show(out);
  const counts = res.reduce((m, r) => ((m[r.label] = (m[r.label] || 0) + 1), m), {});
  verdict(res.length ? 'warn' : 'ok', res.length ? `${res.length} objeto(s) detectado(s)` : 'Nenhum objeto conhecido detectado');
  details(Object.entries(counts).map(([k, n]) => `${n}× ${k}`).join('\n'));
}

// Tabela método -> função. Evita um if/else gigante: RUN[mode()]() chama o método escolhido.
const RUN = { diff: runDiff, normal: runNormal, clip: runClip, objects: runObjects };

function applyMode() {
  const m = mode();
  $('#anom-help').textContent = HELP[m];
  for (const k of Object.keys(RUN)) $(`#opt-${k}`).hidden = k !== m;
  $('#anom-ref-wrap').hidden = !['diff', 'normal'].includes(m);
  $('#anom-ref-title').textContent = m === 'diff' ? 'Imagem de referência (normal)' : 'Imagens do estado normal';
  $('#anom-ref-file').multiple = m === 'normal';
}

export function initAnomaly() {
  document.querySelectorAll('input[name=anom-mode]').forEach((r) => r.addEventListener('change', applyMode));
  applyMode();
  for (const id of ['an-sens', 'an-blur', 'an-area', 'pc-grid', 'pc-thr', 'clip-grid', 'clip-thr', 'obj-thr']) {
    const s = $('#' + id), o = $(`#${id}-v`);
    s.addEventListener('input', () => { o.textContent = s.step && s.step < 1 ? Number(s.value).toFixed(2) : s.value; });
  }
  bindDrop($('#anom-ref-drop'), $('#anom-ref-file'), (fs) => {
    refs = mode() === 'normal' ? [...refs, ...fs] : fs.slice(0, 1); bank = null; thumbs($('#anom-ref-prev'), refs);
  });
  $('#anom-ref-clear').onclick = () => { refs = []; bank = null; thumbs($('#anom-ref-prev'), refs); };
  const setTest = (b) => { test = b; thumbs($('#anom-test-prev'), [b]); };
  bindDrop($('#anom-test-drop'), $('#anom-test-file'), (fs) => fs[0] && setTest(fs[0]));
  $('#anom-cam').onclick = async () => { const b = await cameraCapture(); if (b) setTest(b); };

  $('#anom-go').onclick = async (e) => {
    if (!test) { toast('Envie a imagem a inspecionar.'); return; }
    const btn = e.currentTarget;
    setBusy(btn, true, 'Analisando…');
    $('#anom-explain').disabled = true;
    try { await RUN[mode()](); }
    catch (err) { console.error(err); verdict('warn', 'Erro'); details(err.message); }
    finally { setBusy(btn, false); }
  };

  $('#anom-explain').onclick = async (e) => {
    if (!last) return;
    const btn = e.currentTarget, out = $('#anom-details');
    setBusy(btn, true, 'Explicando…');
    const prev = out.textContent;
    try {
      out.textContent = prev + '\n\n🤖 Analisando com VLM…';
      const en = await askImage(test, 'Describe what looks abnormal, damaged, dangerous or out of place in this image. Be specific and concise.', { maxTokens: 250 });
      const pt = await chat([
        { role: 'system', content: 'Traduza o texto do usuário do inglês para o português do Brasil. Responda SOMENTE com a tradução.' },
        { role: 'user', content: en },
      ], { ...genParams(), temperature: 0, maxTokens: 300 });
      out.textContent = `${prev}\n\n🤖 Descrição da IA:\n${pt}`;
    } catch (err) { out.textContent = `${prev}\n\nErro na explicação: ${err.message}`; }
    finally { setBusy(btn, false); }
  };
}
