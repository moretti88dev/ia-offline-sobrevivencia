import { bus, detectDevice, modelStatus } from './ai.js';
import * as kb from './kb.js';
import { $, $$, toast } from './ui.js';
import { showTab } from './nav.js';
import { initChat } from './tabs/chat.js';
import { initMulti } from './tabs/multimodal.js';
import { initAnomaly } from './tabs/anomaly.js';
import { initOcr } from './tabs/ocr.js';
import { initCyber } from './tabs/cyber.js';
import { initTranslate } from './tabs/translate.js';
import { initKnowledge } from './tabs/knowledge.js';
import { initSystem } from './tabs/system.js';

// ---- Abas ----
$$('.tabs [role=tab]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ---- Tema: escuro → claro → noturno vermelho ----
const themes = ['dark', 'light', 'red'];
const setTheme = (t) => { document.documentElement.dataset.theme = t; try { localStorage.setItem('theme', t); } catch { /* ignore */ } };
try { setTheme(localStorage.getItem('theme') || 'dark'); } catch { /* ignore */ }
$('#theme-btn').addEventListener('click', () => {
  setTheme(themes[(themes.indexOf(document.documentElement.dataset.theme) + 1) % themes.length]);
});

// ---- Sliders de parâmetros ----
for (const [id, out] of [['temp', 'temp-v'], ['topk', 'topk-v'], ['maxtok', 'maxtok-v']]) {
  const s = $('#' + id), o = $('#' + out);
  const upd = () => { o.textContent = id === 'temp' ? Number(s.value).toFixed(1) : s.value; };
  s.addEventListener('input', upd); upd();
}

// ---- Barra de carregamento de modelos ----
const bar = $('#loadbar'), fill = $('#loadfill'), txt = $('#loadtext');
let active = 0;
bus.addEventListener('loading', (e) => {
  active += e.detail.on ? 1 : -1;
  bar.hidden = active <= 0;
  if (active <= 0) { fill.style.width = '0'; active = 0; }
});
bus.addEventListener('progress', (e) => {
  const { label, file, pct, done } = e.detail;
  if (done) return;
  bar.hidden = false;
  fill.style.width = `${Math.min(100, pct || 0)}%`;
  txt.textContent = `Carregando ${label} — ${file?.split('/').pop() || ''} ${pct ? pct.toFixed(0) + '%' : ''}`;
});

// ---- Chips de status ----
const chipNet = $('#chip-net'), chipExt = $('#chip-ext'), chipDev = $('#chip-dev');
function updNet() {
  chipNet.textContent = navigator.onLine ? '● Rede detectada' : '● Offline';
  chipNet.className = 'chip ' + (navigator.onLine ? 'warn' : 'ok');
}
addEventListener('online', updNet); addEventListener('offline', updNet); updNet();

function updExternal() {
  const ext = performance.getEntriesByType('resource').filter((r) => {
    try { return new URL(r.name).origin !== location.origin && !r.name.startsWith('blob:') && !r.name.startsWith('data:'); } catch { return false; }
  });
  chipExt.textContent = `Externas: ${ext.length}`;
  chipExt.className = 'chip ' + (ext.length ? 'bad' : 'ok');
  chipExt.title = ext.length ? ext.map((r) => r.name).join('\n') : 'Nenhuma requisição saiu desta origem';
}
setInterval(updExternal, 3000); updExternal();

detectDevice().then((d) => {
  chipDev.textContent = d === 'webgpu' ? '⚡ WebGPU' : '🧮 CPU (WASM)';
  chipDev.className = 'chip ' + (d === 'webgpu' ? 'ok' : 'warn');
});

// Modelo de texto padrão: o maior disponível em disco
modelStatus().then((st) => { if (st.llmLarge) $('#model-select').value = 'llmLarge'; });

// ---- Inicialização ----
await kb.init().catch((e) => toast('Falha ao carregar a base: ' + e.message));
initChat(); initMulti(); initAnomaly(); initOcr(); initTranslate(); initCyber(); initKnowledge(); initSystem();
showTab(location.hash.slice(1) || 'chat');
