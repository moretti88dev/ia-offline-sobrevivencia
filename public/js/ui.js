// HELPERS DE INTERFACE compartilhados por todas as abas (atalhos de DOM, markdown seguro, avisos, upload, câmera, microfone).
import { marked } from '../vendor/marked/marked.esm.js';
import DOMPurify from '../vendor/dompurify/purify.es.mjs';

// $ e $$: atalhos para querySelector / querySelectorAll (como no jQuery). $$ já devolve um Array de verdade.
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

// Cria um elemento: el("button", { className: "btn", onclick: fn }, "Texto").
// Usa createTextNode para os filhos de texto: é seguro contra XSS (nunca interpreta HTML).
export function el(tag, props = {}, ...kids) {
  const n = Object.assign(document.createElement(tag), props);
  for (const k of kids.flat()) n.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return n;
}

// Markdown -> HTML. DOMPurify limpa o resultado: a resposta de um modelo NUNCA deve ir para innerHTML sem sanitizar.
export function md(text) {
  return DOMPurify.sanitize(marked.parse(text, { breaks: true }));
}

export function toast(msg, ms = 3200) {
  const t = el('div', { className: 'toast', role: 'status' }, msg);
  $('#toasts').append(t);
  setTimeout(() => t.remove(), ms);
}

// Desabilita um botão e troca o texto enquanto uma tarefa roda; ao terminar, restaura o texto original.
export function setBusy(btn, busy, busyText) {
  if (busy) { btn.dataset.label = btn.textContent; if (busyText) btn.textContent = busyText; }
  else if (btn.dataset.label) btn.textContent = btn.dataset.label;
  btn.disabled = busy;
}

/** Liga um <input type=file> a uma zona de arrastar-e-soltar. */
// Faz uma área aceitar arrastar-e-soltar E clique para escolher arquivo.
export function bindDrop(zone, input, onFiles) {
  zone.addEventListener('click', (e) => { if (e.target === zone || e.target.closest('.drop-hint')) input.click(); });
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('over'));
  zone.addEventListener('drop', (e) => { e.preventDefault(); zone.classList.remove('over'); onFiles([...e.dataTransfer.files]); });
  input.addEventListener('change', () => { onFiles([...input.files]); input.value = ''; });
}

/** Abre a câmera num diálogo e devolve um Blob JPEG (ou null se cancelado). */
export async function cameraCapture() {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false }); }
  catch (e) { toast('Câmera indisponível: ' + e.message); return null; }
  const dlg = el('dialog', { className: 'cam' });
  const video = el('video', { autoplay: true, playsInline: true, muted: true });
  video.srcObject = stream;
  const shot = el('button', { className: 'btn primary', type: 'button' }, '📸 Capturar');
  const cancel = el('button', { className: 'btn', type: 'button' }, 'Cancelar');
  dlg.append(video, el('div', { className: 'row' }, shot, cancel));
  document.body.append(dlg);
  dlg.showModal();
  return new Promise((resolve) => {
    const done = (blob) => { stream.getTracks().forEach((t) => t.stop()); dlg.close(); dlg.remove(); resolve(blob); };
    cancel.onclick = () => done(null);
    shot.onclick = () => {
      const c = el('canvas', { width: video.videoWidth, height: video.videoHeight });
      c.getContext('2d').drawImage(video, 0, 0);
      c.toBlob((b) => done(b), 'image/jpeg', 0.92);
    };
  });
}

/** Grava áudio do microfone. */
// Começa a gravar o microfone; devolve { stop() } que encerra e entrega o áudio como Blob. Só funciona em localhost ou HTTPS.
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const rec = new MediaRecorder(stream), parts = [];
  rec.ondataavailable = (e) => parts.push(e.data);
  rec.start();
  return {
    stop: () => new Promise((resolve) => {
      rec.onstop = () => { stream.getTracks().forEach((t) => t.stop()); resolve(new Blob(parts, { type: rec.mimeType || 'audio/webm' })); };
      rec.stop();
    }),
  };
}

export const fmtBytes = (n) => (n > 1e9 ? `${(n / 1e9).toFixed(2)} GB` : `${(n / 1e6).toFixed(0)} MB`);

/** Lê os parâmetros de geração dos sliders compartilhados. */
// Lê temperature/topK/maxTokens/modelo dos controles da barra lateral (usados nas abas Chat e Multimodal).
export function genParams() {
  return {
    temperature: parseFloat($('#temp').value),
    topK: parseInt($('#topk').value, 10),
    maxTokens: parseInt($('#maxtok').value, 10),
    modelKey: $('#model-select').value,
  };
}
