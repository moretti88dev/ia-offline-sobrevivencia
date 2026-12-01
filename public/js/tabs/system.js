// ABA SISTEMA: diagnóstico do ambiente (GPU, threads, memória) e quais modelos estão em disco. Também libera RAM.

import { MODELS } from '../config.js';
import { detectDevice, modelStatus, loadedModels, release } from '../ai.js';
import { $, el, fmtBytes } from '../ui.js';
import { onShow } from '../nav.js';

async function render() {
  const dev = await detectDevice();
  let gpu = '—';
  try { const a = await navigator.gpu?.requestAdapter(); const i = a?.info; gpu = i ? `${i.vendor} ${i.architecture || ''} ${i.description || ''}`.trim() : '—'; } catch { /* ignore */ }
  let est = {};
  try { est = await navigator.storage.estimate(); } catch { /* ignore */ }
  const rows = [
    ['Rede', navigator.onLine ? 'detectada (o app não a usa)' : 'offline'],
    ['Backend', dev === 'webgpu' ? 'WebGPU (GPU)' : 'WASM (CPU)'],
    ['GPU', gpu],
    ['Threads', self.crossOriginIsolated ? `multi (${navigator.hardwareConcurrency})` : 'única (sem isolamento de origem)'],
    ['Memória (aprox.)', navigator.deviceMemory ? `${navigator.deviceMemory} GB` : '—'],
    ['Armazenamento', est.usage ? `${fmtBytes(est.usage)} usados` : '—'],
    ['Contexto seguro', self.isSecureContext ? 'sim (câmera/microfone liberados)' : 'não — use http://localhost'],
  ];
  $('#sys-env').replaceChildren(...rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, v)]));

  const st = await modelStatus(), loaded = loadedModels();
  const box = $('#sys-models');
  box.replaceChildren(...Object.entries(MODELS).map(([key, m]) => {
    const row = el('div', { className: 'mrow' }, el('span', { className: 'name' }, m.label, el('br'), el('span', { className: 'hint' }, m.repo)));
    row.append(el('span', { className: 'tag', style: `color:var(--${st[key] ? 'ok' : 'danger'})` }, st[key] ? 'em disco' : 'ausente'));
    return row;
  }));
  if (loaded.length) {
    const b = el('button', { className: 'btn small', type: 'button' }, `Liberar RAM (${loaded.length} modelo(s) carregado(s))`);
    b.onclick = async () => { for (const k of loaded) await release(k); render(); };
    box.append(b);
  }
  if (Object.values(st).some((v) => !v)) box.append(el('p', { className: 'hint' }, 'Modelos ausentes: rode "npm run models" (ou models:full) com internet e recarregue.'));
}

export function initSystem() { onShow('sys', render); }
