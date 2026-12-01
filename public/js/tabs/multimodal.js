// ABA MULTIMODAL (equivalente ao exemplo-05, porém offline): imagem -> texto (SmolVLM) e áudio -> texto (Whisper).
// A pergunta pode ser traduzida PT->EN antes de ir ao modelo de imagem (que entende melhor inglês) e a resposta volta EN->PT.
import { askImage, transcribe, chat, stopGeneration, translate, modelStatus } from '../ai.js';
import * as kb from '../kb.js';
import { $, el, bindDrop, cameraCapture, startRecording, setBusy, toast, genParams } from '../ui.js';
import { sendToChat } from './chat.js';

let file = null, recorder = null, busy = false, lastResult = '';

function preview() {
  const box = $('#multi-preview');
  box.replaceChildren();
  if (!file) return;
  const url = URL.createObjectURL(file);
  box.append(file.type.startsWith('audio') ? el('audio', { src: url, controls: true }) : el('img', { src: url, alt: 'Pré-visualização' }));
}
function setFile(f) { file = f; preview(); }

const llmText = (system, user, extra = {}) =>
  chat([{ role: 'system', content: system }, { role: 'user', content: user }], { ...genParams(), temperature: 0, maxTokens: 400, ...extra });

// Tradução: usa o NLLB (dedicado) se estiver em disco; senão recai no LLM de chat.
let nllbOk;
// mt = machine translation. Usa o NLLB se estiver em disco; senão cai no LLM de chat como plano B.
async function mt(text, src, tgt, llmSystem, onPartial) {
  nllbOk ??= (await modelStatus()).nllb;
  if (nllbOk) return translate(text, src, tgt, { onProgress: onPartial });
  return llmText(llmSystem, text, { onToken: onPartial && ((_t, full) => onPartial(full)) });
}

async function run() {
  const out = $('#multi-out'), q = $('#multi-q').value.trim(), tr = $('#multi-tr').checked;
  if (!file) { toast('Escolha uma imagem ou áudio primeiro.'); return; }
  busy = true;
  $('#multi-go').hidden = true; $('#multi-stop').hidden = false;
  try {
    if (file.type.startsWith('image')) {
      let prompt = q || 'Describe this image in detail. Point out anything unusual, damaged, dangerous or out of place.';
      if (q && tr) { out.textContent = 'Traduzindo pergunta…'; prompt = await mt(q, 'por_Latn', 'eng_Latn', 'Translate the user text from Portuguese to English. Output ONLY the translation.'); }
      out.textContent = 'Analisando imagem…';
      const en = await askImage(file, prompt, { highRes: $('#multi-hires').checked, onToken: (_t, full) => { out.textContent = full; } });
      lastResult = en;
      if (tr && en) {
        out.textContent = 'Traduzindo resposta…';
        lastResult = await mt(en, 'eng_Latn', 'por_Latn', 'Traduza o texto do usuário do inglês para o português do Brasil. Responda SOMENTE com a tradução.',
          (p) => { out.textContent = p; });
      }
      out.textContent = lastResult;
    } else {
      out.textContent = 'Transcrevendo áudio…';
      const text = await transcribe(file, { modelKey: await bestAsr() });
      lastResult = `Transcrição:\n${text}`;
      out.textContent = lastResult;
      if (q) {
        out.textContent += '\n\nPensando…';
        let ctx = '';
        if ($('#use-rag').checked) { try { ctx = (await kb.search(`${q} ${text}`, 2)).map((h) => `${h.title}: ${h.text}`).join('\n\n'); } catch { /* sem RAG */ } }
        const ans = await chat([
          { role: 'system', content: 'Você responde em português do Brasil, de forma objetiva, com base na transcrição de um áudio' + (ctx ? ' e no contexto fornecido.' : '.') },
          { role: 'user', content: `TRANSCRIÇÃO:\n${text}\n\n${ctx ? `CONTEXTO:\n${ctx}\n\n` : ''}PERGUNTA: ${q}` },
        ], { ...genParams(), onToken: (_t, full) => { out.textContent = `${lastResult}\n\nResposta:\n${full}`; } });
        lastResult += `\n\nResposta:\n${ans}`;
        out.textContent = lastResult;
      }
    }
  } catch (e) {
    console.error(e);
    out.textContent = `Erro: ${e.message}`;
  } finally {
    busy = false; $('#multi-go').hidden = false; $('#multi-stop').hidden = true;
  }
}

// Escolhe o Whisper Base (melhor em português) se estiver baixado; senão o Tiny.
async function bestAsr() {
  try { const r = await fetch('/models/onnx-community/whisper-base/config.json', { method: 'HEAD' }); if (r.ok) return 'asrBase'; } catch { /* usa tiny */ }
  return 'asr';
}

export function initMulti() {
  bindDrop($('#multi-drop'), $('#multi-file'), (fs) => fs[0] && setFile(fs[0]));
  $('#multi-cam').onclick = async () => { const b = await cameraCapture(); if (b) setFile(new File([b], 'camera.jpg', { type: 'image/jpeg' })); };
  $('#multi-clear').onclick = () => { setFile(null); $('#multi-out').textContent = 'Aguardando entrada.'; };
  $('#multi-mic').onclick = async (e) => {
    const btn = e.currentTarget;
    try {
      if (!recorder) { recorder = await startRecording(); btn.textContent = '⏹ Parar gravação'; return; }
      const blob = await recorder.stop(); recorder = null; btn.textContent = '🎙 Gravar áudio';
      setFile(new File([blob], 'gravacao.webm', { type: blob.type }));
    } catch (err) { recorder = null; btn.textContent = '🎙 Gravar áudio'; toast('Microfone indisponível: ' + err.message); }
  };
  $('#multi-go').onclick = () => { if (!busy) run(); };
  $('#multi-stop').onclick = () => stopGeneration();
  $('#multi-to-chat').onclick = () => lastResult && sendToChat(`Com base nisto, o que devo fazer?\n\n${lastResult}`);
  $('#multi-to-kb').onclick = async () => {
    if (!lastResult) return;
    await kb.addDoc({ title: `Análise ${new Date().toLocaleString('pt-BR')}`, text: lastResult });
    toast('Salvo na base de conhecimento');
  };
}
