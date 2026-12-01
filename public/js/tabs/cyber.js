// ABA CYBER · GPU: chat com modelos grandes rodando no llama.cpp (CUDA) pela API local /gpu/*.
// Foco: cibersegurança, OSINT, redes e AppSec, em uso defensivo/autorizado.
//
// Diferença para a aba Chat: aqui o modelo NÃO roda no navegador; o servidor (server.mjs) o executa na GPU e este arquivo
// conversa com ele via fetch com streaming (SSE: linhas "data: {...}" que chegam aos poucos).
import { GPU } from '../config.js';
import { $, el, md, toast } from '../ui.js';
import { onShow } from '../nav.js';

// Regras comuns a todos os modos: idioma, postura defensiva/autorizada e honestidade (não inventar CVE/versão).
const BASE = `Você é um assistente sênior de segurança da informação que funciona 100% offline.
Responda em português do Brasil, de forma técnica, precisa e organizada (títulos curtos, listas, blocos de código quando útil).
Pressuponha que o usuário é um profissional atuando em ambiente AUTORIZADO (defesa, auditoria, pentest com escopo, CTF, pesquisa ou estudo).
Priorize detecção, mitigação e correção; ao descrever técnicas ofensivas, explique o suficiente para entender, testar em laboratório e defender, e indique como detectar e corrigir.
Se o pedido for claramente contra alvo sem autorização (invasão, vigilância ou fraude contra terceiros), recuse brevemente e ofereça a alternativa defensiva ou de laboratório.
Se não tiver certeza ou não souber, diga isso. Nunca invente CVEs, números de versão, hashes ou fontes; indique o que precisa ser verificado.`;

// Modos = prompts de sistema especializados. Para criar um novo modo, basta adicionar uma entrada (label, sys, ex) aqui.
export const MODES = {
  soc: {
    label: 'SOC / Resposta a incidentes',
    sys: `${BASE}\nFoco: triagem de alertas, análise de logs, MITRE ATT&CK (cite táticas/técnicas), IOCs, contenção, erradicação, recuperação, linha do tempo e relatório. Ao analisar logs, liste evidências, hipótese, nível de confiança e próximos passos.`,
    ex: ['Analise este log de autenticação e diga se há indícios de password spraying.', 'Monte um playbook de resposta a ransomware em um servidor de arquivos Windows.', 'Escreva uma regra Sigma para detectar execução suspeita de PowerShell codificado.'],
  },
  osint: {
    label: 'OSINT',
    sys: `${BASE}\nFoco: metodologia OSINT em fontes abertas e legais: planejamento e escopo, ciclo de inteligência, verificação de fontes e imagens (geolocalização, metadados, cronologia), pegada digital da PRÓPRIA organização (DNS, certificados, vazamentos, exposição em buscadores), due diligence e antifraude. Valorize ética, LGPD e proporcionalidade. Você NÃO tem acesso à internet: não finja consultar sites; explique COMO e ONDE o analista deve procurar e como validar, e ajude a organizar e correlacionar os dados que o usuário colar. Não ajude a perseguir, expor ou identificar pessoas privadas.`,
    ex: ['Monte um plano OSINT para mapear a superfície de exposição da minha empresa.', 'Como verificar se uma foto de uma notícia é antiga ou foi manipulada?', 'Organize estes dados coletados em uma linha do tempo e aponte lacunas.'],
  },
  net: {
    label: 'Redes / Infraestrutura',
    sys: `${BASE}\nFoco: TCP/IP, DNS, TLS, roteamento, VLANs, firewall (iptables/nftables/pf), VPN/WireGuard/IPsec, Wi-Fi, segmentação e zero trust, hardening de Linux/Windows, análise de pcap/Nmap/Zeek/Suricata (a partir de texto colado), troubleshooting e arquitetura segura. Dê comandos exatos e explique o que cada um faz; avise quando um comando for destrutivo.`,
    ex: ['Projete a segmentação de rede de um escritório pequeno com servidor, câmeras IP e Wi-Fi de visitantes.', 'Explique esta saída do nmap e o que eu deveria corrigir.', 'Escreva regras nftables para um servidor web que só aceita 80/443 e SSH da LAN.'],
  },
  appsec: {
    label: 'AppSec / Revisão de código',
    sys: `${BASE}\nFoco: revisão de código seguro, OWASP Top 10, ASVS, CWE, injeção, autenticação/sessão, controle de acesso (IDOR/BOLA), SSRF, XSS, CSRF, desserialização, segredos, dependências e supply chain, criptografia, APIs, containers, IaC e CI/CD. Ao revisar código: liste cada achado com severidade, CWE, trecho afetado, como seria explorado em teste autorizado e a CORREÇÃO com código. Não aponte problemas que não existem no código mostrado. Faça threat modeling (STRIDE) quando pedido.`,
    ex: ['Revise este endpoint e liste vulnerabilidades com CWE e correção.', 'Faça um threat model STRIDE de uma API REST com login JWT e upload de arquivos.', 'Escreva uma regra Semgrep para detectar SQL montado por concatenação.'],
  },
  general: {
    label: 'Cibersegurança geral',
    sys: `${BASE}\nFoco: conceitos, frameworks (NIST CSF, ISO 27001, CIS Controls, MITRE ATT&CK/D3FEND), gestão de riscos, criptografia aplicada, IAM, nuvem, malware (análise estática e comportamento, em laboratório), forense digital e conscientização.`,
    ex: ['Explique a diferença entre SAST, DAST e IAST e quando usar cada um.', 'Monte um checklist de hardening para Windows Server.', 'Como funciona o ataque pass-the-hash e como mitigá-lo?'],
  },
};

let status = null, history = [], busy = false, ctl = null, loading = false;

const api = (path, body) => fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined).then(async (r) => {
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j;
});

// Consulta /api/gpu/status e atualiza a tela (modelo carregado, VRAM, modelos disponíveis).
async function refresh() {
  try { status = await api('/api/gpu/status'); } catch { status = null; }
  const sel = $('#cy-model');
  const prev = sel.value;
  sel.replaceChildren(...Object.entries(GPU.models).map(([k, m]) => {
    const present = status?.models?.[k]?.present;
    return el('option', { value: k, disabled: !present }, `${m.label}${present ? '' : ' (não baixado)'}`);
  }));
  sel.value = status?.running || (prev && !sel.querySelector(`option[value=${prev}]`)?.disabled ? prev : '') || [...sel.options].find((o) => !o.disabled)?.value || '';
  const g = status?.gpu;
  const run = status?.running;
  $('#cy-status').textContent = !status ? 'Servidor indisponível'
    : !status.installed ? 'llama.cpp não instalado — rode: npm run gpu:setup'
    : run ? `● ${GPU.models[run].label} carregado na GPU` : '○ Nenhum modelo na GPU';
  $('#cy-status').className = 'chip ' + (run ? 'ok' : 'warn');
  $('#cy-gpu').textContent = g ? `${g.name} · ${(g.usedMB / 1024).toFixed(1)}/${(g.totalMB / 1024).toFixed(0)} GB VRAM` : 'GPU NVIDIA não detectada';
  $('#cy-load').textContent = run && run === sel.value ? 'Recarregar' : 'Carregar na GPU';
  $('#cy-unload').disabled = !run;
  $('#cy-about').textContent = GPU.models[sel.value]?.about || '';
  $('#cy-think-wrap').hidden = !GPU.models[sel.value]?.thinking;
}

async function loadModel() {
  if (loading) return;
  const key = $('#cy-model').value;
  if (!key) return;
  loading = true; $('#cy-load').disabled = true;
  $('#cy-status').textContent = `Carregando ${GPU.models[key].label} na GPU…`; $('#cy-status').className = 'chip warn';
  try {
    if (status?.running === key) await api('/api/gpu/stop', {});
    await api('/api/gpu/start', { model: key });
    toast('Modelo carregado na GPU');
  } catch (e) { toast('Falha: ' + e.message, 7000); }
  loading = false; $('#cy-load').disabled = false;
  await refresh();
}

function addMsg(role, text = '') {
  $('#cy-log .empty')?.remove();
  const m = el('div', { className: `msg ${role === 'user' ? 'user' : 'bot'}` });
  if (role === 'user') m.textContent = text; else m.innerHTML = md(text);
  $('#cy-log').append(m);
  m.scrollIntoView({ block: 'end' });
  return m;
}

function setBusy(on) {
  busy = on;
  $('#cy-send').textContent = on ? 'Parar' : 'Enviar';
  $('#cy-send').classList.toggle('stop', on);
}

// Envia a pergunta ao modelo e lê a resposta em streaming.
// Detalhes: anexo vai dentro da mensagem; Qwen3 recebe /no_think para pular o raciocínio; o AbortController cancela a geração (botão Parar).
async function ask(text) {
  if (busy || !text.trim()) return;
  if (!status?.running) { toast('Carregue um modelo na GPU primeiro.'); return; }
  const key = status.running, model = GPU.models[key];
  const attach = $('#cy-attach-text').value;
  const content = attach ? `${text}\n\n--- ANEXO (${$('#cy-attach-name').textContent}) ---\n\`\`\`\n${attach}\n\`\`\`` : text;
  setBusy(true);
  addMsg('user', attach ? `${text}\n\n📎 ${$('#cy-attach-name').textContent} (${attach.length} caracteres)` : text);
  const bot = addMsg('bot', ''); bot.classList.add('streaming'); bot.textContent = 'Pensando…';
  const think = model.thinking && $('#cy-think').checked;
  const messages = [
    { role: 'system', content: MODES[$('#cy-mode').value].sys },
    ...history.slice(-8).map((h) => ({ ...h, content: h.content.length > 4000 ? `${h.content.slice(0, 4000)}\n[…truncado…]` : h.content })),
    { role: 'user', content: model.thinking && !think ? `${content} /no_think` : content },
  ];
  ctl = new AbortController();
  const t0 = performance.now();
  let full = '', reasoning = '', n = 0;
  try {
    const r = await fetch('/gpu/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl.signal,
      body: JSON.stringify({
        messages, stream: true,
        temperature: parseFloat($('#cy-temp').value), top_k: parseInt($('#cy-topk').value, 10), top_p: 0.9,
        max_tokens: parseInt($('#cy-max').value, 10),
      }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `HTTP ${r.status}`);
    // Lê o corpo da resposta aos pedaços. "buf" junta bytes até formar linhas completas, pois um evento pode chegar partido ao meio.
    const reader = r.body.getReader(), dec = new TextDecoder();
    let buf = '';
    const render = () => {
      bot.innerHTML = (reasoning ? `<details class="think"><summary>Raciocínio</summary><pre>${DOMPurify.sanitize(reasoning)}</pre></details>` : '') + md(full);
      bot.scrollIntoView({ block: 'end' });
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
        try {
          const d = JSON.parse(line.slice(5)).choices?.[0]?.delta || {};
          if (d.reasoning_content) reasoning += d.reasoning_content;
          if (d.content) { full += d.content; n++; }
          if (d.content || d.reasoning_content) render();
        } catch { /* linha parcial */ }
      }
    }
    bot.classList.remove('streaming');
    full = full.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    bot.innerHTML = (reasoning ? `<details class="think"><summary>Raciocínio</summary><pre>${DOMPurify.sanitize(reasoning)}</pre></details>` : '') + md(full || '_(sem resposta)_');
    const secs = (performance.now() - t0) / 1000;
    bot.append(el('div', { className: 'meta' }, `${model.label.split(' — ')[0]} · ~${n} tokens · ${secs.toFixed(1)} s · ${(n / secs).toFixed(0)} tok/s`));
    history.push({ role: 'user', content }, { role: 'assistant', content: full });
  } catch (e) {
    bot.classList.remove('streaming');
    if (e.name === 'AbortError') bot.append(el('div', { className: 'meta' }, '— interrompido —'));
    else bot.textContent = `Erro: ${e.message}`;
  } finally { ctl = null; setBusy(false); }
}

function setMode() {
  const m = MODES[$('#cy-mode').value];
  $('#cy-suggest').replaceChildren(...m.ex.map((t) => el('button', { type: 'button', textContent: t, onclick: () => { $('#cy-input').value = t; $('#cy-input').focus(); } })));
}

export function initCyber() {
  $('#cy-mode').append(...Object.entries(MODES).map(([k, m]) => el('option', { value: k }, m.label)));
  $('#cy-mode').onchange = () => { setMode(); history = []; };
  setMode();
  for (const [id, out] of [['cy-temp', 'cy-temp-v'], ['cy-topk', 'cy-topk-v'], ['cy-max', 'cy-max-v']]) {
    const s = $('#' + id), o = $('#' + out), upd = () => { o.textContent = id === 'cy-temp' ? Number(s.value).toFixed(1) : s.value; };
    s.addEventListener('input', upd); upd();
  }
  $('#cy-model').onchange = refresh;
  $('#cy-load').onclick = loadModel;
  $('#cy-unload').onclick = async () => { try { await api('/api/gpu/stop', {}); } catch (e) { toast(e.message); } refresh(); };
  $('#cy-form').addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) { ctl?.abort(); return; }
    const q = $('#cy-input').value; $('#cy-input').value = '';
    ask(q);
  });
  $('#cy-input').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#cy-form').requestSubmit(); } });
  $('#cy-new').onclick = () => {
    ctl?.abort(); history = []; $('#cy-attach-text').value = ''; $('#cy-attach-name').textContent = '';
    $('#cy-log').replaceChildren(el('div', { className: 'empty' }, el('p', {}, 'Nova conversa.')));
  };
  $('#cy-file').onchange = async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (f.size > 400_000) { toast('Arquivo grande demais (máx. 400 KB de texto). Cole só o trecho relevante.'); return; }
    $('#cy-attach-text').value = await f.text();
    $('#cy-attach-name').textContent = f.name;
    toast(`Anexado: ${f.name}`);
  };
  $('#cy-detach').onclick = () => { $('#cy-attach-text').value = ''; $('#cy-attach-name').textContent = ''; };
  onShow('cy', refresh);
  setInterval(() => { if (!$('#tab-cy').hidden && !loading) refresh(); }, 15000);
}
