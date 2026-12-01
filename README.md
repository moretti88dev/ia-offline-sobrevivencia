# IA Offline

Página local de IA que roda **100% sem internet**, baseada nos exemplos 04 (temperature / topK) e 05 (multimodal) do módulo 01, mas sem depender do Chrome nem do Gemini Nano (que exigem download online e só existem no Chrome).

| Aba | O que faz | Modelo / pacote |
|---|---|---|
| **Chat** | Conversa com *temperature*, *top K*, máx. tokens, streaming e botão Parar. Opção de usar a base de conhecimento (RAG) com as fontes citadas. | Gemma 3 1B ou Qwen2.5 0.5B (Transformers.js) |
| **Cyber · GPU** | Chat com modelos grandes na GPU NVIDIA (RTX 3060 12 GB), em 5 modos: SOC/resposta a incidentes, OSINT, Redes, AppSec/revisão de código e cibersegurança geral. Anexa logs, código e configs. Streaming, raciocínio opcional e métricas de tok/s. | llama.cpp (CUDA) + Foundation-Sec 8B, Qwen3 8B, Qwen2.5-Coder 14B |
| **Multimodal** | Imagem → texto, áudio → texto (+ pergunta sobre o áudio), câmera e microfone. Traduz PT⇄EN com o LLM local, como no exemplo 05. | SmolVLM 256M, Whisper Base/Tiny |
| **Anomalias** | 4 métodos: comparar com referência (pixels), aprender o “normal” (CLIP por regiões, estilo PatchCore), semântico zero-shot (CLIP) e objetos (DETR). Mapa de calor, caixas e botão “Explicar com IA”. | CLIP ViT-B/32, DETR, JS puro |
| **Tradutor** | Tradução offline entre 20 idiomas (PT, EN, ES, FR, DE, IT, RU, UK, AR, ZH, JA, KO, HI, TR, SW e mais). Texto longo por trechos, voz via Whisper, leitura em voz alta (se o sistema tiver voz local), frases de emergência e atalho a partir do OCR. A aba Multimodal também usa este tradutor. | NLLB-200 600M (Transformers.js) |
| **OCR** | Lê texto de fotos (placas, rótulos, manuais). Português e inglês. | Tesseract.js |
| **Conhecimento** | 23 guias de sobrevivência e primeiros socorros + seus documentos (.txt, .md, .pdf). Busca híbrida lexical + semântica. | MiniSearch, E5 multilíngue, PDF.js, idb-keyval |
| **Sistema** | Diagnóstico: GPU, threads, modelos em disco, memória. | — |

Temas: escuro, claro (sol) e **noturno vermelho** (botão ◐ no topo).

## Instalação rápida pelo Release (Windows, sem instalar nada)

Baixe os pacotes da página de [Releases](../../releases) e **extraia todos na mesma pasta** (todos criam `ia-offline/`):

| Pacote | O que tem | Tamanho |
|---|---|---|
| `ia-offline-app-win64` | App, bibliotecas e Node portátil | ~60 MB |
| `ia-offline-modelos-base` | Qwen 0,5B e Gemma 3 1B (chat) | ~1,2 GB |
| `ia-offline-modelos-visao-voz` | Imagem, anomalias, OCR/voz e busca | ~0,6 GB |
| `ia-offline-modelos-traducao-NC` | Tradutor NLLB-200 (**uso não comercial**) | ~0,7 GB |
| `ia-offline-gpu-runtime-win64` | llama.cpp CUDA (camada GPU) | ~0,8 GB |

Depois, dê dois cliques em `iniciar.bat`. Os modelos GGUF da camada GPU (5 a 9 GB cada) não vão no Release: rode `node scripts/setup-gpu.mjs` (ou copie a pasta `gpu/models`). Confira os arquivos com `SHA256SUMS.txt`. Licenças de cada modelo em [NOTICE-LICENCAS.md](NOTICE-LICENCAS.md).

Para gerar esses pacotes você mesmo: `npm run release` (saída em `dist/`).

## Instalação pelo código-fonte (uma vez, com internet)

```bash
npm install
npm run setup        # copia bibliotecas JS/WASM para public/vendor
npm run models       # baixa modelos essenciais  (~2,1 GB)
npm run models:full  # opcional: + Gemma 3 1B e Whisper Base (~+1 GB, total ~3,3 GB)
npm run verify       # confere se tudo está em disco
```

## Camada GPU (opcional, PC com NVIDIA)

Os modelos acima (Transformers.js) são o **modo leve**: rodam em qualquer navegador, inclusive no celular. Para um PC com GPU NVIDIA há uma segunda camada, com modelos de 8–14 bilhões de parâmetros focados em segurança:

```bash
npm run gpu:setup       # llama.cpp CUDA + Foundation-Sec 8B + Qwen3 8B + Qwen2.5-Coder 14B (~19 GB)
npm run gpu:setup:all   # inclui também o Coder 7B (para placas de 8 GB)
node scripts/setup-gpu.mjs --only=sec   # só um modelo
```

Na aba **Cyber · GPU**, escolha o modelo e clique em *Carregar na GPU*. O próprio servidor inicia o `llama-server` (somente neste computador) e a página conversa com ele por `/gpu/*`, na mesma origem, então a CSP continua bloqueando qualquer saída para a internet.

| Modelo | Arquivo | VRAM aprox. | Uso |
|---|---|---|---|
| Foundation-Sec 1.1 8B Instruct (Cisco) | 4,9 GB | ~6 GB | SOC, MITRE ATT&CK, CVE/CWE, resposta a incidentes |
| Qwen3 8B | 5,0 GB | ~7 GB | Redes, OSINT, logs, planejamento (com modo de raciocínio) |
| Qwen2.5-Coder 14B | 9,0 GB | ~11 GB | AppSec, revisão de código, Sigma/YARA/Semgrep |
| Qwen2.5-Coder 7B | 4,7 GB | ~6 GB | Versão leve do anterior (8 GB de VRAM) |

Só um modelo fica na GPU por vez. Requer driver NVIDIA recente (CUDA 12.4+) e `curl` + `tar` (já vêm no Windows 10/11). Os arquivos ficam em `gpu/` (fora do Git). Licenças: Qwen (Apache-2.0); Foundation-Sec segue a licença do Cisco Foundation AI (veja o cartão do modelo); llama.cpp (MIT).

> Uso defensivo e em ambientes autorizados. Os modelos não têm internet: não confie em CVEs, versões ou comandos sem conferir, e não use OSINT para perseguir pessoas.

## Uso (sem internet)

```bash
node server.mjs            # http://localhost:8080
node server.mjs --host=0.0.0.0 --port=8080   # abre para outros aparelhos da rede local
```

No Windows, dê dois cliques em `iniciar.bat`.

**Para o equipamento isolado:** (inclua também `gpu/` se for usar a camada GPU) copie a pasta do projeto **sem** `node_modules` (só precisa de Node.js 18+ instalado). `public/vendor` e `public/models` já têm tudo.

Use `localhost` (ou HTTPS): câmera e microfone só funcionam em contexto seguro.

## Garantias de operação offline

- Nenhum CDN: bibliotecas em `public/vendor`, modelos em `public/models`, sem fontes externas.
- O servidor envia uma **Content-Security-Policy** que bloqueia qualquer conexão fora da própria origem.
- O indicador “Externas: N” no topo conta recursos buscados fora do servidor local. Deve ser 0; antivírus que injetam scripts na página (ex.: Kaspersky) podem aparecer ali, passe o mouse para ver a origem.

## Desempenho e requisitos

- **WebGPU** (Chrome/Edge atuais com GPU): rápido. Sem GPU cai automaticamente em **WASM/CPU**, mais lento, mas funciona.
- RAM: ~4 GB livres para Qwen 0.5B; ~6 GB para Gemma 3 1B. Aba Sistema → “Liberar RAM” descarrega modelos.
- O primeiro uso de cada modelo carrega os arquivos do disco (alguns segundos). Os modelos são carregados sob demanda.
- Modelos testados em disco: o Qwen2.5 1.5B (arquivo único de 1,8 GB) **não** cabe no limite de memória do WASM; por isso o modelo grande é o Gemma 3 1B.

## Limites e avisos importantes

- São modelos **pequenos**: podem errar, inventar detalhes e interpretar mal imagens/áudio (ex.: o SmolVLM erra posições e o Whisper erra palavras). Confira as fontes citadas no chat e use temperatura baixa (≤0,4) para procedimentos.
- A detecção de anomalias é um **auxílio**, não um sistema de segurança certificado. Ajuste sensibilidade/limiar e confirme visualmente.
- O conteúdo de primeiros socorros é geral e conservador; **não substitui treinamento nem atendimento profissional**. Revise os guias em `public/data/survival-kb.json` com especialistas do seu contexto antes de depender deles.
- **NLLB-200 (aba Tradutor) é CC-BY-NC-4.0: somente uso não comercial.** Lista completa em [NOTICE-LICENCAS.md](NOTICE-LICENCAS.md).
- Gemma 3 é distribuído sob os termos de uso do Gemma; Qwen2.5-0.5B (Apache-2.0), SmolVLM (Apache-2.0), Whisper (MIT), CLIP (MIT), DETR (Apache-2.0), multilingual-e5 (MIT).

## Pacotes usados (todos gratuitos / open source)

`@huggingface/transformers` (inclui onnxruntime-web: WASM + WebGPU), `tesseract.js` + `tesseract.js-core` + `@tesseract.js-data/por` + `@tesseract.js-data/eng`, `pdfjs-dist`, `marked`, `dompurify`, `minisearch`, `idb-keyval`.

## Para desenvolvedores

Leia o [Guia do desenvolvedor](docs/GUIA-DEV.md): arquitetura, fluxos, receitas (nova aba, novo modelo, novo guia), glossário e solução de problemas. O código tem comentários em português explicando o porquê de cada parte.

## Estrutura

```text
server.mjs              servidor estático sem dependências (CSP, COOP/COEP, Range)
scripts/                setup-offline, download-models, verify
public/
  index.html, css/
  js/ai.js              camada de IA (LLM, VLM, Whisper, CLIP, DETR, embeddings)
  js/vision.js          comparação de pixels, regiões, mapas de calor
  js/kb.js              base de conhecimento + busca híbrida
  js/config.js          lista de modelos (editável)
  js/tabs/*.js          uma aba por arquivo
  data/survival-kb.json guias embutidos
  vendor/  models/      bibliotecas e modelos locais
```

Para trocar ou adicionar modelos, edite `public/js/config.js` e rode `npm run models`.
