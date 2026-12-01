# IA Offline Â· SobrevivÃªncia

PÃ¡gina local de IA que roda **100% sem internet**, baseada nos exemplos 04 (temperature / topK) e 05 (multimodal) do mÃ³dulo 01, mas sem depender do Chrome nem do Gemini Nano (que exigem download online e sÃ³ existem no Chrome).

| Aba | O que faz | Modelo / pacote |
|---|---|---|
| **Chat** | Conversa com *temperature*, *top K*, mÃ¡x. tokens, streaming e botÃ£o Parar. OpÃ§Ã£o de usar a base de conhecimento (RAG) com as fontes citadas. | Gemma 3 1B ou Qwen2.5 0.5B (Transformers.js) |
| **Multimodal** | Imagem â†’ texto, Ã¡udio â†’ texto (+ pergunta sobre o Ã¡udio), cÃ¢mera e microfone. Traduz PTâ‡„EN com o LLM local, como no exemplo 05. | SmolVLM 256M, Whisper Base/Tiny |
| **Anomalias** | 4 mÃ©todos: comparar com referÃªncia (pixels), aprender o â€œnormalâ€ (CLIP por regiÃµes, estilo PatchCore), semÃ¢ntico zero-shot (CLIP) e objetos (DETR). Mapa de calor, caixas e botÃ£o â€œExplicar com IAâ€. | CLIP ViT-B/32, DETR, JS puro |
| **Tradutor** | Tradução offline entre 20 idiomas (PT, EN, ES, FR, DE, IT, RU, UK, AR, ZH, JA, KO, HI, TR, SW e mais). Texto longo por trechos, voz via Whisper, leitura em voz alta (se o sistema tiver voz local), frases de emergência e atalho a partir do OCR. A aba Multimodal também usa este tradutor. | NLLB-200 600M (Transformers.js) |
| **OCR** | LÃª texto de fotos (placas, rÃ³tulos, manuais). PortuguÃªs e inglÃªs. | Tesseract.js |
| **Conhecimento** | 23 guias de sobrevivÃªncia e primeiros socorros + seus documentos (.txt, .md, .pdf). Busca hÃ­brida lexical + semÃ¢ntica. | MiniSearch, E5 multilÃ­ngue, PDF.js, idb-keyval |
| **Sistema** | DiagnÃ³stico: GPU, threads, modelos em disco, memÃ³ria. | â€” |

Temas: escuro, claro (sol) e **noturno vermelho** (botÃ£o â— no topo).

## InstalaÃ§Ã£o (uma vez, com internet)

```bash
npm install
npm run setup        # copia bibliotecas JS/WASM para public/vendor
npm run models       # baixa modelos essenciais  (~2,1 GB)
npm run models:full  # opcional: + Gemma 3 1B e Whisper Base (~+1 GB, total ~3,3 GB)
npm run verify       # confere se tudo estÃ¡ em disco
```

## Uso (sem internet)

```bash
node server.mjs            # http://localhost:8080
node server.mjs --host=0.0.0.0 --port=8080   # abre para outros aparelhos da rede local
```

No Windows, dÃª dois cliques em `iniciar.bat`.

**Para o equipamento isolado:** copie a pasta do projeto **sem** `node_modules` (sÃ³ precisa de Node.js 18+ instalado). `public/vendor` e `public/models` jÃ¡ tÃªm tudo.

Use `localhost` (ou HTTPS): cÃ¢mera e microfone sÃ³ funcionam em contexto seguro.

## Garantias de operaÃ§Ã£o offline

- Nenhum CDN: bibliotecas em `public/vendor`, modelos em `public/models`, sem fontes externas.
- O servidor envia uma **Content-Security-Policy** que bloqueia qualquer conexÃ£o fora da prÃ³pria origem.
- O indicador â€œExternas: Nâ€ no topo conta recursos buscados fora do servidor local. Deve ser 0; antivÃ­rus que injetam scripts na pÃ¡gina (ex.: Kaspersky) podem aparecer ali, passe o mouse para ver a origem.

## Desempenho e requisitos

- **WebGPU** (Chrome/Edge atuais com GPU): rÃ¡pido. Sem GPU cai automaticamente em **WASM/CPU**, mais lento, mas funciona.
- RAM: ~4 GB livres para Qwen 0.5B; ~6 GB para Gemma 3 1B. Aba Sistema â†’ â€œLiberar RAMâ€ descarrega modelos.
- O primeiro uso de cada modelo carrega os arquivos do disco (alguns segundos). Os modelos sÃ£o carregados sob demanda.
- Modelos testados em disco: o Qwen2.5 1.5B (arquivo Ãºnico de 1,8 GB) **nÃ£o** cabe no limite de memÃ³ria do WASM; por isso o modelo grande Ã© o Gemma 3 1B.

## Limites e avisos importantes

- SÃ£o modelos **pequenos**: podem errar, inventar detalhes e interpretar mal imagens/Ã¡udio (ex.: o SmolVLM erra posiÃ§Ãµes e o Whisper erra palavras). Confira as fontes citadas no chat e use temperatura baixa (â‰¤0,4) para procedimentos.
- A detecÃ§Ã£o de anomalias Ã© um **auxÃ­lio**, nÃ£o um sistema de seguranÃ§a certificado. Ajuste sensibilidade/limiar e confirme visualmente.
- O conteÃºdo de primeiros socorros Ã© geral e conservador; **nÃ£o substitui treinamento nem atendimento profissional**. Revise os guias em `public/data/survival-kb.json` com especialistas do seu contexto antes de depender deles.
- Gemma 3 Ã© distribuÃ­do sob os termos de uso do Gemma; Qwen2.5-0.5B (Apache-2.0), SmolVLM (Apache-2.0), Whisper (MIT), CLIP (MIT), DETR (Apache-2.0), multilingual-e5 (MIT).

## Pacotes usados (todos gratuitos / open source)

`@huggingface/transformers` (inclui onnxruntime-web: WASM + WebGPU), `tesseract.js` + `tesseract.js-core` + `@tesseract.js-data/por` + `@tesseract.js-data/eng`, `pdfjs-dist`, `marked`, `dompurify`, `minisearch`, `idb-keyval`.

## Estrutura

```
server.mjs              servidor estÃ¡tico sem dependÃªncias (CSP, COOP/COEP, Range)
scripts/                setup-offline, download-models, verify
public/
  index.html, css/
  js/ai.js              camada de IA (LLM, VLM, Whisper, CLIP, DETR, embeddings)
  js/vision.js          comparaÃ§Ã£o de pixels, regiÃµes, mapas de calor
  js/kb.js              base de conhecimento + busca hÃ­brida
  js/config.js          lista de modelos (editÃ¡vel)
  js/tabs/*.js          uma aba por arquivo
  data/survival-kb.json guias embutidos
  vendor/  models/      bibliotecas e modelos locais
```

Para trocar ou adicionar modelos, edite `public/js/config.js` e rode `npm run models`.
