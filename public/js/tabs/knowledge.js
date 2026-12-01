// ABA CONHECIMENTO: lista, busca e gerencia os guias e os documentos do usuário (a lógica de busca está em kb.js).

import * as kb from '../kb.js';
import { $, el, toast, setBusy } from '../ui.js';
import { onShow } from '../nav.js';

function stat() {
  const s = kb.stats();
  $('#kb-stat').textContent = `${s.docs} docs · ${s.chunks} trechos · busca semântica: ${s.semanticReady ? 'pronta' : `${s.embedded}/${s.chunks} (clique em Indexar)`}`;
}

function item(d, snippet) {
  const det = el('details', { className: 'kb-item' }, el('summary', {}, `${d.custom ? '✎ ' : ''}${d.title}`));
  det.append(el('div', { className: 'body' }, snippet ?? d.text));
  if (d.tags?.length) det.append(el('div', { className: 'tags' }, d.tags.map((t) => `#${t}`).join('  ')));
  if (d.custom) {
    const del = el('button', { className: 'btn small danger', type: 'button', style: 'margin:0 .8rem .8rem' }, 'Remover');
    del.onclick = async () => { await kb.removeDoc(d.id); toast('Removido'); render(); };
    det.append(del);
  }
  return det;
}

async function render() {
  const q = $('#kb-q').value.trim(), list = $('#kb-list');
  list.replaceChildren();
  if (q) {
    const hits = await kb.search(q, 8);
    if (!hits.length) list.append(el('p', { className: 'hint' }, 'Nada encontrado.'));
    hits.forEach((h) => list.append(item({ title: h.title, custom: h.custom, id: h.docId }, h.text)));
  } else {
    kb.docs().forEach((d) => list.append(item(d)));
  }
  stat();
}

export function initKnowledge() {
  let timer;
  $('#kb-q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(render, 250); });
  onShow('kb', render);
  $('#kb-index').onclick = async (e) => {
    const btn = e.currentTarget;
    setBusy(btn, true, 'Indexando…');
    try {
      await kb.buildSemanticIndex((a, b) => { $('#kb-stat').textContent = `Indexando ${a}/${b}…`; });
      toast('Busca semântica pronta');
    } catch (err) { console.error(err); toast('Falha ao indexar: ' + err.message); }
    finally { setBusy(btn, false); stat(); }
  };
  $('#kb-file-btn').onclick = () => $('#kb-file').click();
  $('#kb-file').onchange = async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      $('#kb-text').value = await kb.readFileText(f);
      if (!$('#kb-title').value) $('#kb-title').value = f.name.replace(/\.[^.]+$/, '');
    } catch (err) { toast('Não foi possível ler o arquivo: ' + err.message); }
    e.target.value = '';
  };
  $('#kb-add').onclick = async () => {
    const text = $('#kb-text').value.trim();
    if (!text) { toast('Cole ou importe um texto.'); return; }
    await kb.addDoc({ title: $('#kb-title').value, text });
    $('#kb-title').value = ''; $('#kb-text').value = '';
    toast('Documento adicionado. Reindexe a busca semântica para incluí-lo.');
    render();
  };
  render();
}
