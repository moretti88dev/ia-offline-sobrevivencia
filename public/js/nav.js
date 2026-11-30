import { $, $$ } from './ui.js';

const listeners = new Map();
export function onShow(tab, fn) { listeners.set(tab, fn); }

export function showTab(name) {
  if (!$(`#tab-${name}`)) name = 'chat';
  $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  $$('.panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  // Os parâmetros do modelo só importam em Chat e Multimodal
  $('.params').style.display = ['chat', 'multi'].includes(name) ? '' : 'none';
  $('.layout').style.gridTemplateColumns = ['chat', 'multi'].includes(name) ? '' : '1fr';
  listeners.get(name)?.();
  history.replaceState(null, '', `#${name}`);
}
