// ABA CHAT: conversa com o LLM local, com RAG opcional (base de conhecimento) e modo sobrevivência.
// Fluxo de ask(): [busca RAG] -> monta mensagens (system + histórico + contexto + pergunta) -> chat() com streaming -> mostra fontes.

import { chat, stopGeneration } from '../ai.js';
import * as kb from '../kb.js';
import { $, el, md, toast, genParams } from '../ui.js';
import { showTab } from '../nav.js';

// Prompt de sistema: define o papel e as regras do assistente. Modelos pequenos obedecem melhor a regras curtas, diretas e explícitas.
const SYS_SURVIVAL = `Você é um assistente de sobrevivência e primeiros socorros que funciona totalmente offline.
Responda SEMPRE em português do Brasil, de forma clara, objetiva e em passos curtos numerados quando for um procedimento.
Priorize a segurança: comece pela ação mais urgente. Use SOMENTE as partes do CONTEXTO que respondem à pergunta e ignore o resto; se o contexto não cobrir a pergunta, diga que não tem certeza em vez de inventar. Não repita o contexto, não misture assuntos e não adicione tópicos que não foram perguntados.
Em risco de vida, recomende buscar ajuda profissional (SAMU 192, Bombeiros 193) quando possível. Nunca invente doses de remédios.`;
const SYS_GENERAL = 'Você é um assistente prestativo. Responda em português do Brasil de forma clara e objetiva.';

let history = []; // [{role, content}] (sem o contexto RAG, para economizar tokens)
let busy = false;

function addMsg(role, text = '') {
  $('#chat-log .empty')?.remove();
  const m = el('div', { className: `msg ${role === 'user' ? 'user' : 'bot'}` });
  if (role === 'user') m.textContent = text; else m.innerHTML = md(text);
  $('#chat-log').append(m);
  m.scrollIntoView({ block: 'end' });
  return m;
}

function setBusy(on) {
  busy = on;
  const b = $('#chat-send');
  b.textContent = on ? 'Parar' : 'Enviar';
  b.classList.toggle('stop', on);
}

// Só os 6 últimos itens do histórico vão ao modelo (modelos pequenos têm contexto curto); o contexto RAG vai só na pergunta atual, não no histórico.
export async function ask(question) {
  if (busy || !question.trim()) return;
  setBusy(true);
  addMsg('user', question);
  const bot = addMsg('bot', '');
  bot.classList.add('streaming');
  bot.textContent = 'Pensando…';
  const t0 = performance.now();
  let hits = [];
  try {
    if ($('#use-rag').checked) {
      // k=2: poucos trechos. Contexto demais confunde modelos pequenos e eles passam a misturar assuntos.
      try { hits = await kb.search(question, 2); } catch (e) { console.warn('RAG falhou', e); }
    }
    const survival = $('#persona-survival').checked;
    const context = hits.length ? `CONTEXTO:\n${hits.map((h, i) => `[${i + 1}] ${h.title}: ${h.text}`).join('\n\n')}\n\n` : '';
    const messages = [
      { role: 'system', content: survival ? SYS_SURVIVAL : SYS_GENERAL },
      ...history.slice(-6),
      { role: 'user', content: `${context}PERGUNTA: ${question}` },
    ];
    const p = genParams();
    let tokens = 0;
    const answer = await chat(messages, {
      ...p,
      onToken: (_t, full) => { tokens++; bot.innerHTML = md(full); bot.scrollIntoView({ block: 'end' }); },
    });
    bot.classList.remove('streaming');
    bot.innerHTML = md(answer || '_(sem resposta)_');
    if (hits.length) bot.append(el('div', { className: 'src' }, 'Fontes:', ...hits.map((h) => el('span', {}, h.title))));
    const secs = (performance.now() - t0) / 1000;
    bot.append(el('div', { className: 'meta' }, `${tokens} tokens · ${secs.toFixed(1)} s · T=${p.temperature} K=${p.topK}`));
    history.push({ role: 'user', content: question }, { role: 'assistant', content: answer });
  } catch (e) {
    console.error(e);
    bot.classList.remove('streaming');
    bot.textContent = `Erro: ${e.message}. Verifique se os modelos foram baixados (aba Sistema).`;
  } finally { setBusy(false); }
}

/** Usado por outras abas para enviar texto ao chat. */
export function sendToChat(text) { showTab('chat'); $('#chat-input').value = text; $('#chat-input').focus(); }

export function initChat() {
  const input = $('#chat-input');
  $('#chat-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) { stopGeneration(); return; }
    const q = input.value; input.value = '';
    ask(q);
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#chat-form').requestSubmit(); }
  });
  $('#chat-new').addEventListener('click', () => {
    if (busy) stopGeneration();
    history = [];
    $('#chat-log').replaceChildren(el('div', { className: 'empty' }, el('p', {}, 'Nova conversa iniciada.')));
    toast('Conversa reiniciada');
  });
  document.querySelectorAll('.suggest button').forEach((b) => b.addEventListener('click', () => ask(b.textContent)));
}
