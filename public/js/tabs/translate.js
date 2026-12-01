// ABA TRADUTOR 100% offline: NLLB-200 (texto, 20 idiomas) + Whisper (voz) + Web Speech (ler em voz alta, se houver voz local).
// run() traduz por trechos para mostrar progresso e permitir parar; runId descarta resultados de traduções antigas (condição de corrida).
import { LANGS, translate, transcribe, modelStatus } from '../ai.js';
import { $, el, toast, setBusy, startRecording } from '../ui.js';
import { showTab } from '../nav.js';
import { sendToChat } from './chat.js';

const PHRASES = [
  'Preciso de ajuda médica urgente.',
  'Estou ferido.',
  'Onde há água potável?',
  'Estou perdido. Pode me mostrar o caminho?',
  'Você tem comida, abrigo ou remédios?',
  'Sou alérgico a medicamentos.',
  'Há outras pessoas feridas aqui.',
  'Por favor, chame o resgate.',
  'Não consigo respirar bem.',
  'Estou com frio e preciso me aquecer.',
];

const BCP47 = { por: 'pt', eng: 'en', spa: 'es', fra: 'fr', deu: 'de', ita: 'it', rus: 'ru', ukr: 'uk', arb: 'ar', zho: 'zh', jpn: 'ja', kor: 'ko', hin: 'hi', tur: 'tr', swh: 'sw', pol: 'pl', nld: 'nl', heb: 'he', fas: 'fa', vie: 'vi' };
const PLACEHOLDER = 'A tradução aparecerá aqui. Roda 100% no seu aparelho (NLLB-200).';

// Estado: busy = traduzindo; cancel = pedido de parada; runId = número da execução atual; hasResult = existe tradução válida na tela.
let busy = false, cancel = false, recorder = null, timer = null, runId = 0, ready = false, hasResult = false;

// Usada por outras abas (ex.: OCR) para abrir o Tradutor já com um texto.
export function sendToTranslate(text, src = 'por_Latn') {
  showTab('tr');
  $('#tr-src').value = src;
  if ($('#tr-tgt').value === src) $('#tr-tgt').value = src === 'por_Latn' ? 'eng_Latn' : 'por_Latn';
  $('#tr-in').value = text;
  $('#tr-in').focus();
}

async function run() {
  const text = $('#tr-in').value.trim(), out = $('#tr-out');
  if (!text) { out.textContent = PLACEHOLDER; hasResult = false; return; }
  if (!ready) { toast('Modelo de tradução ausente. Rode "npm run models".'); return; }
  const id = ++runId;
  busy = true; cancel = false; hasResult = false;
  $('#tr-go').hidden = true; $('#tr-stop').hidden = false;
  try {
    out.textContent = 'Carregando tradutor…';
    const res = await translate(text, $('#tr-src').value, $('#tr-tgt').value, {
      onProgress: (partial, i, n) => {
        if (id !== runId) throw new Error('__cancel');
        out.textContent = partial;
        $('#tr-status').textContent = n > 1 ? `Trecho ${i}/${n}` : '';
        if (cancel) throw new Error('__cancel');
      },
    });
    if (id === runId) { out.textContent = res; hasResult = true; }
  } catch (e) {
    if (e.message !== '__cancel') { console.error(e); out.textContent = `Erro: ${e.message}`; }
  } finally {
    if (id === runId) { busy = false; $('#tr-status').textContent = ''; $('#tr-go').hidden = false; $('#tr-stop').hidden = true; }
  }
}

function speak() {
  const t = hasResult ? $('#tr-out').textContent.trim() : '';
  if (!t || !('speechSynthesis' in window)) { toast('Nada para ler ou voz indisponível neste navegador.'); return; }
  const lang = BCP47[$('#tr-tgt').value.slice(0, 3)] || 'en';
  const voice = speechSynthesis.getVoices().find((x) => x.localService && x.lang.toLowerCase().startsWith(lang));
  if (!voice) { toast(`Nenhuma voz local de "${LANGS[$('#tr-tgt').value].name}" instalada no sistema.`); return; }
  const u = new SpeechSynthesisUtterance(t);
  u.lang = voice.lang; u.voice = voice;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}

export function initTranslate() {
  const opts = Object.entries(LANGS).map(([k, v]) => el('option', { value: k }, v.name));
  $('#tr-src').append(...opts.map((o) => o.cloneNode(true)));
  $('#tr-tgt').append(...opts);
  $('#tr-src').value = 'por_Latn'; $('#tr-tgt').value = 'eng_Latn';

  modelStatus().then((st) => {
    ready = !!st.nllb;
    if (!ready) $('#tr-out').textContent = 'Modelo de tradução não encontrado em disco. Rode "npm run models" com internet uma vez.';
  });

  $('#tr-go').onclick = run;
  $('#tr-stop').onclick = () => { cancel = true; };
  $('#tr-swap').onclick = () => {
    const s = $('#tr-src').value; $('#tr-src').value = $('#tr-tgt').value; $('#tr-tgt').value = s;
    if (hasResult) { $('#tr-in').value = $('#tr-out').textContent; $('#tr-out').textContent = PLACEHOLDER; hasResult = false; }
  };
  $('#tr-clear').onclick = () => { $('#tr-in').value = ''; $('#tr-out').textContent = PLACEHOLDER; hasResult = false; };
  $('#tr-in').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); run(); } });
  $('#tr-in').addEventListener('input', () => {
    if (!$('#tr-live').checked) return;
    clearTimeout(timer);
    timer = setTimeout(() => { if (busy) { cancel = true; setTimeout(run, 400); } else run(); }, 900);
  });
  $('#tr-copy').onclick = async () => {
    if (!hasResult) return;
    try { await navigator.clipboard.writeText($('#tr-out').textContent); toast('Copiado'); } catch { toast('Não foi possível copiar'); }
  };
  $('#tr-speak').onclick = speak;
  $('#tr-to-chat').onclick = () => { if (hasResult) sendToChat($('#tr-out').textContent.trim()); };

  $('#tr-mic').onclick = async (e) => {
    const btn = e.currentTarget;
    try {
      if (!recorder) { recorder = await startRecording(); btn.textContent = '⏹ Parar'; return; }
      const blob = await recorder.stop(); recorder = null;
      setBusy(btn, true, 'Transcrevendo…');
      let key = 'asr';
      try { if ((await fetch('/models/onnx-community/whisper-base/config.json', { method: 'HEAD' })).ok) key = 'asrBase'; } catch { /* tiny */ }
      const text = await transcribe(blob, { language: LANGS[$('#tr-src').value].whisper, modelKey: key });
      $('#tr-in').value = ($('#tr-in').value ? $('#tr-in').value + ' ' : '') + text;
      setBusy(btn, false); btn.textContent = '🎙 Falar';
      run();
    } catch (err) { recorder = null; setBusy(btn, false); btn.textContent = '🎙 Falar'; toast('Microfone indisponível: ' + err.message); }
  };

  $('#tr-phrases').append(...PHRASES.map((p) => el('button', {
    type: 'button', className: 'btn small', textContent: p,
    onclick: () => {
      $('#tr-src').value = 'por_Latn';
      if ($('#tr-tgt').value === 'por_Latn') $('#tr-tgt').value = 'eng_Latn';
      $('#tr-in').value = p; run();
    },
  })));
}
