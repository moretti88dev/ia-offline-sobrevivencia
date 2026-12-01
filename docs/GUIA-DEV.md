# Guia do desenvolvedor

Documento para quem está chegando no projeto (inclusive juniores). Leia na ordem: **1 → 4** para entender, **5** para mexer, **6** para quando algo der errado.

---

## 1. O que é este projeto

Um app web que roda **100% sem internet** e reúne:

| Aba | O que faz |
|---|---|
| Chat | Conversa com um modelo de linguagem (LLM) local + base de conhecimento (RAG) |
| **Cyber · GPU** | Modelos grandes (8–14 B) na placa NVIDIA, focados em segurança |
| Multimodal | Imagem → texto e áudio → texto |
| Anomalias | Detecta o que está "fora do normal" em imagens (4 métodos) |
| Tradutor | Tradução offline entre 20 idiomas |
| OCR | Lê texto em fotos |
| Conhecimento | Guias de sobrevivência + seus documentos |
| Sistema | Diagnóstico do ambiente e dos modelos |

Existem **duas camadas de IA**, de propósito:

| | Modo leve | Camada GPU |
|---|---|---|
| Onde roda | No navegador (WebAssembly / WebGPU) | No PC, via `llama-server` (llama.cpp + CUDA) |
| Biblioteca | Transformers.js + ONNX Runtime | llama.cpp |
| Formato do modelo | ONNX | GGUF |
| Tamanho dos modelos | 0,2–1 B parâmetros | 8–14 B parâmetros |
| Funciona em | Qualquer navegador, inclusive celular | PC com GPU NVIDIA (12 GB de VRAM recomendado) |
| Arquivos em | `public/models/` | `gpu/models/` |

**Por que dois modos?** O navegador limita a memória (um arquivo de modelo perto de 2 GB já falhou nos nossos testes), então modelos grandes precisam rodar fora dele. Mantemos o modo leve para celular e consultas simples.

---

## 2. Rodando pela primeira vez

Precisa de **Node.js 18+**. A primeira instalação exige internet; depois o app é offline.

```bash
npm install
npm run setup        # copia as bibliotecas para public/vendor
npm run models       # baixa os modelos do modo leve (~2 GB)
npm run verify       # confere se está tudo no disco
node server.mjs      # abre em http://localhost:8080

# opcional, para a camada GPU (NVIDIA):
npm run gpu:setup    # llama.cpp + 3 modelos (~19 GB)
```

> Se `npm run verify` mostrar ✖, ele diz exatamente o que falta e qual comando rodar.

---

## 3. Mapa das pastas

```
server.mjs              Servidor (arquivos estáticos + controle da GPU + proxy)
scripts/
  setup-offline.mjs     Copia bibliotecas de node_modules → public/vendor
  download-models.mjs   Baixa os modelos do modo leve (Hugging Face)
  setup-gpu.mjs         Baixa llama.cpp + modelos GGUF da camada GPU
  verify.mjs            Confere se tudo está em disco
public/                 O que o navegador enxerga (a "raiz" do site)
  index.html            Toda a estrutura da tela (abas, formulários)
  css/style.css         Estilos e os 3 temas (escuro, claro, vermelho noturno)
  js/
    main.js             Ponto de entrada: liga tudo
    config.js           Lista de modelos (modo leve e GPU)  ← comece por aqui
    ai.js               Toda a IA do navegador (chat, visão, voz, tradução...)
    kb.js               Base de conhecimento e busca (RAG)
    vision.js           Comparação de imagens em JS puro
    ui.js, nav.js       Helpers de tela e navegação entre abas
    tabs/*.js           Uma aba por arquivo
  data/survival-kb.json Guias de sobrevivência embutidos
  vendor/               Bibliotecas copiadas (gerado, fora do Git)
  models/               Modelos do modo leve (gerado, fora do Git)
gpu/                    llama.cpp e modelos GGUF (gerado, fora do Git)
```

**Regra de ouro:** as abas (`tabs/*.js`) não falam direto com o Transformers.js. Elas chamam funções de `ai.js`. Assim o cache de modelos e a configuração offline ficam num só lugar.

---

## 4. Como as peças se conectam

```mermaid
flowchart LR
  subgraph Navegador
    UI[index.html + tabs/*.js] --> AI[ai.js<br/>Transformers.js]
    UI --> KB[kb.js<br/>MiniSearch + IndexedDB]
    UI --> V[vision.js]
    AI -->|pede arquivos| S
    UI -->|/gpu/*| S
  end
  subgraph Computador
    S[server.mjs] -->|serve| M[(public/models<br/>public/vendor)]
    S -->|inicia e faz proxy| L[llama-server<br/>CUDA]
    L --> G[(gpu/models<br/>GGUF)]
  end
```

### 4.1 Fluxo do Chat com RAG

1. Você digita a pergunta (`tabs/chat.js`, função `ask`).
2. `kb.search()` acha 2 trechos relevantes (busca **lexical** + **semântica**, fundidas por RRF).
3. Monta as mensagens: *regras do sistema* + histórico + trechos + pergunta.
4. `ai.chat()` gera a resposta **token a token** (streaming) e a tela vai atualizando.
5. Mostra as fontes usadas, para você conferir.

### 4.2 Fluxo da camada GPU

1. Aba **Cyber · GPU** → "Carregar na GPU" → `POST /api/gpu/start`.
2. `server.mjs` executa o `llama-server.exe` com o modelo e espera o `/health`.
3. Cada pergunta vai por `POST /gpu/v1/chat/completions`; o servidor repassa ao llama-server e devolve o stream (SSE).
4. Só **um** modelo fica na GPU por vez; trocar de modelo reinicia o processo.

### 4.3 Por que o app é "offline de verdade"

- **Sem CDN:** bibliotecas em `public/vendor`, modelos em `public/models`.
- **CSP** (cabeçalho do `server.mjs`): o navegador **bloqueia** qualquer conexão para fora da própria origem.
- `env.allowRemoteModels = false` em `ai.js`: se faltar um modelo, dá erro em vez de tentar a internet.
- O chip **Externas** no topo deve mostrar `0`. Antivírus podem injetar scripts e aumentar o número (passe o mouse para ver a origem).

---

## 5. Receitas (como mexer)

### 5.1 Adicionar uma aba nova

1. **`index.html`**: crie o botão `<button role="tab" data-tab="meu">Meu</button>` e a seção `<section class="panel" id="tab-meu" hidden>…</section>`. O nome precisa ser o mesmo nos dois (`meu`).
2. **`js/tabs/meu.js`**: exporte `initMeu()`. Use `$('#id')` e `el(...)` de `ui.js`. Para rodar algo quando a aba abrir, use `onShow('meu', fn)` de `nav.js`.
3. **`js/main.js`**: importe e chame `initMeu()` junto das outras.
4. Se a aba não usa os sliders de temperatura/topK, nada a fazer: `nav.js` só os mostra em Chat e Multimodal.

### 5.2 Adicionar um modelo do modo leve

1. Em `config.js`, adicione uma entrada em `MODELS` (`repo`, `dtype`, `components`, `tier`).
2. `npm run models -- --only=suaChave`.
3. Em `ai.js`, crie um `getXxx()` com `load('chave', () => pipeline(...))` seguindo os existentes.
4. A aba Sistema já o lista sozinha (ela percorre `MODELS`).

### 5.3 Adicionar um modelo da camada GPU

1. Em `config.js`, adicione em `GPU.models` (`repo`, `file` GGUF, `ctx`, `gb`, `about`).
2. `node scripts/setup-gpu.mjs --only=suaChave`.
3. Ele aparece sozinho no seletor da aba Cyber.
4. **Conta de VRAM:** tamanho do arquivo + cache de contexto (cresce com `ctx`) + ~1 GB. Em 12 GB, modelos Q4 de até ~9 GB cabem com `ctx` 8192 e `kvq8: true`.

### 5.4 Adicionar um guia de sobrevivência

Edite `public/data/survival-kb.json` e acrescente `{ "id", "title", "tags": [], "text" }`. Escreva em frases curtas e objetivas; modelos pequenos usam melhor texto direto. Depois, na aba Conhecimento, clique em **Indexar** para atualizar a busca semântica.

### 5.5 Criar um modo novo na aba Cyber

Em `tabs/cyber.js`, acrescente uma entrada em `MODES` (`label`, `sys` = prompt de sistema, `ex` = exemplos clicáveis). Reaproveite o texto `BASE`.

### 5.6 Trocar o idioma ou acrescentar idiomas do tradutor

Adicione em `LANGS` (`ai.js`) o código NLLB (ex.: `ron_Latn`) e o nome do idioma para o Whisper.

---

## 6. Conceitos que aparecem no código

| Termo | Explicação curta |
|---|---|
| **LLM** | Modelo que gera texto prevendo o próximo *token* (pedaço de palavra) |
| **Token** | Unidade de texto do modelo; ~¾ de uma palavra |
| **Temperature** | Quanto de "aleatoriedade" ao escolher o próximo token. 0 = sempre o mais provável |
| **Top K** | Só sorteia entre os K tokens mais prováveis |
| **Contexto (`ctx`)** | Quantos tokens o modelo "lembra" de uma vez (pergunta + histórico + resposta) |
| **Quantização (q4, q8)** | Guardar os pesos com menos bits: arquivo menor e mais rápido, com pequena perda de qualidade |
| **Embedding** | Lista de números que representa o *significado* de um texto/imagem; coisas parecidas ficam próximas |
| **RAG** | Buscar trechos relevantes antes de perguntar ao modelo, para ele responder com base neles |
| **RRF** | Forma de fundir dois rankings somando `1/(60+posição)` |
| **ONNX / GGUF** | Formatos de arquivo de modelo (navegador / llama.cpp) |
| **WASM / WebGPU** | Rodar código pesado no navegador: na CPU / na GPU |
| **CSP** | Cabeçalho que diz ao navegador com quem a página pode falar |
| **SSE** | Resposta que chega aos poucos (linhas `data: ...`), usada no streaming |
| **VRAM** | Memória da placa de vídeo; limita o tamanho do modelo na camada GPU |

---

## 7. Problemas comuns

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| Tela mostra "modelo ausente" | Modelo não baixado | `npm run models` e `npm run verify` |
| `std::bad_alloc` ao carregar modelo | Arquivo único grande demais para o WASM do navegador | Use modelo menor/mais quantizado, ou a camada GPU |
| Cyber diz "llama.cpp não instalado" | Falta `gpu/bin` | `npm run gpu:setup` |
| Carregar na GPU falha / demora | VRAM insuficiente ou outro programa usando a placa | Feche jogos/navegadores com GPU; use modelo menor (`coder7`) |
| `EADDRINUSE` ao iniciar | Porta 8080 ocupada (servidor antigo) | Feche o outro `node` ou use `--port=8090` |
| Download de modelos falha com erro de certificado | Rede com inspeção TLS | Os scripts já usam `curl`; confira se o `curl` existe e rode de novo (é retomável) |
| Câmera/microfone não abrem | Página sem contexto seguro | Use `http://localhost` ou HTTPS |
| Chip "Externas" > 0 | Antivírus injetando scripts | Passe o mouse no chip: se a origem não é do app, ignore |
| Respostas inventadas | Modelo pequeno alucinando | Baixe a temperature (≤0,4), ative a base de conhecimento, confira as fontes |
| Mudei um JS e nada mudou | Cache do navegador | Recarregue com Ctrl+F5 |

Dica de depuração: abra o DevTools (F12) → **Console** (erros) e **Network** (o que foi pedido ao servidor).

---

## 8. Segurança: regras que não se quebram

1. **Nunca** coloque texto vindo de modelo ou de usuário em `innerHTML` sem passar por `md()` (que usa DOMPurify). Para texto simples use `textContent` ou `el()`.
2. **Não afrouxe a CSP** do `server.mjs`. Ela é a garantia de que nada sai para a internet.
3. As rotas que **iniciam processos** (`/api/gpu/start|stop`) só aceitam chamadas do próprio computador e da própria origem. Não remova essas checagens.
4. Não adicione bibliotecas por CDN. Instale com `npm`, copie com `scripts/setup-offline.mjs`.
5. Conteúdo de primeiros socorros e de segurança é **auxílio**, não substitui profissional. Mantenha os avisos na interface.
6. A aba Cyber é para uso **defensivo e autorizado**; mantenha esse enquadramento nos prompts.

---

## 9. Convenções do código

- JavaScript moderno com **módulos ES** (`import`/`export`), sem build e sem framework: o que você escreve é o que o navegador executa.
- Comentários em português explicando o **porquê**, não o óbvio.
- Uma aba = um arquivo; funções de inicialização chamadas `initNome()`.
- Nada de estado global solto: o estado de cada aba fica no topo do próprio arquivo.
- Antes de abrir um PR: `npm run verify` e abrir cada aba no navegador olhando o Console (deve ficar sem erros).

---

## 10. Para estudar em seguida

1. Leia `config.js` e depois `ai.js` (blocos 1 a 5).
2. Leia `tabs/chat.js` junto com `kb.js` para ver o RAG completo.
3. Leia `vision.js` + `tabs/anomaly.js` (método `diff` é o mais simples).
4. Por último, `server.mjs` (a parte da GPU) e `tabs/cyber.js`.
