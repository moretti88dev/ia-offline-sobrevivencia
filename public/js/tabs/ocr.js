// ABA OCR: lê texto de fotos com Tesseract.js (worker, núcleo WASM e idiomas servidos de /vendor/tesseract).
// O worker é reaproveitado entre leituras; só é recriado se o idioma mudar.
import * as kb from '../kb.js';
import { $, el, bindDrop, cameraCapture, setBusy, toast } from '../ui.js';
import { sendToChat } from './chat.js';
import { sendToTranslate } from './translate.js';

let file = null, worker = null, workerLang = '';

function loadScript(src) {
  return new Promise((res, rej) => {
    if (window.Tesseract) return res();
    const s = el('script', { src, onload: res, onerror: () => rej(new Error('Falha ao carregar Tesseract')) });
    document.head.append(s);
  });
}

async function getWorker(lang) {
  await loadScript('/vendor/tesseract/tesseract.min.js');
  if (worker && workerLang === lang) return worker;
  await worker?.terminate();
  worker = await window.Tesseract.createWorker(lang.split('+'), 1, {
    workerPath: '/vendor/tesseract/worker.min.js',
    corePath: '/vendor/tesseract/core',
    langPath: '/vendor/tesseract/lang',
    gzip: true,
    cacheMethod: 'none',
    workerBlobURL: false,
    logger: (m) => { if (m.status === 'recognizing text') $('#ocr-conf').textContent = `Lendo… ${(m.progress * 100).toFixed(0)}%`; },
  });
  workerLang = lang;
  return worker;
}

function setFile(f) {
  file = f;
  const box = $('#ocr-prev');
  box.replaceChildren();
  if (f) box.append(el('img', { src: URL.createObjectURL(f), alt: 'Imagem para OCR' }));
}

export function initOcr() {
  bindDrop($('#ocr-drop'), $('#ocr-file'), (fs) => fs[0] && setFile(fs[0]));
  $('#ocr-cam').onclick = async () => { const b = await cameraCapture(); if (b) setFile(new File([b], 'camera.jpg', { type: 'image/jpeg' })); };
  $('#ocr-go').onclick = async (e) => {
    if (!file) { toast('Escolha uma imagem.'); return; }
    const btn = e.currentTarget;
    setBusy(btn, true, 'Lendo…');
    try {
      const w = await getWorker($('#ocr-lang').value);
      const { data } = await w.recognize(file);
      $('#ocr-out').value = data.text.trim();
      $('#ocr-conf').textContent = `Confiança média: ${data.confidence.toFixed(0)}%`;
    } catch (err) { console.error(err); toast('Erro no OCR: ' + err.message); }
    finally { setBusy(btn, false); }
  };
  $('#ocr-to-chat').onclick = () => { const t = $('#ocr-out').value.trim(); if (t) sendToChat(`Explique e resuma este texto lido de uma imagem:\n\n${t}`); };
  $('#ocr-to-tr').onclick = () => { const t = $('#ocr-out').value.trim(); if (t) sendToTranslate(t, $('#ocr-lang').value === 'eng' ? 'eng_Latn' : 'por_Latn'); };
  $('#ocr-to-kb').onclick = async () => {
    const t = $('#ocr-out').value.trim();
    if (!t) return;
    await kb.addDoc({ title: `OCR ${new Date().toLocaleString('pt-BR')}`, text: t });
    toast('Salvo na base de conhecimento');
  };
}
