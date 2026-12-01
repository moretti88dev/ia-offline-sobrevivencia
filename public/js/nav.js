// NAVEGAÇÃO ENTRE ABAS.
// Cada aba é uma <section class="panel" id="tab-NOME"> no index.html e um botão com data-tab="NOME".
// showTab(nome) mostra um painel e esconde os outros. onShow(nome, fn) registra algo para rodar quando a aba abrir.

import { $, $$ } from './ui.js';

const listeners = new Map();
// Registra uma função a ser chamada toda vez que a aba "tab" for aberta (ex.: atualizar status).
export function onShow(tab, fn) { listeners.set(tab, fn); }

export function showTab(name) {
  if (!$(`#tab-${name}`)) name = 'chat';
  $$('.tabs [role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  $$('.panel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  // Os parâmetros do modelo só importam em Chat e Multimodal
  $('.params').style.display = ['chat', 'multi'].includes(name) ? '' : 'none';
  $('.layout').style.gridTemplateColumns = ['chat', 'multi'].includes(name) ? '' : '1fr';
  listeners.get(name)?.();
  // Atualiza o #hash da URL sem recarregar a página, para o link abrir direto nesta aba.
  history.replaceState(null, '', `#${name}`);
}
