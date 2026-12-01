# Licenças de terceiros

O código deste projeto está sob a licença indicada em `package.json` (MIT). Os modelos e bibliotecas abaixo **não são do projeto** e mantêm as licenças originais. Confira sempre o cartão do modelo antes de redistribuir ou usar comercialmente.

## Modelos (modo leve, `public/models`)

| Modelo | Licença | Uso comercial |
|---|---|---|
| Qwen2.5 0.5B Instruct | Apache-2.0 | Sim |
| Gemma 3 1B Instruct | Termos de uso do Gemma (Google) | Sim, com as condições dos termos |
| SmolVLM 256M | Apache-2.0 | Sim |
| Whisper tiny / base | MIT | Sim |
| CLIP ViT-B/32 | MIT | Sim |
| DETR ResNet-50 | Apache-2.0 | Sim |
| multilingual-e5-small | MIT | Sim |
| **NLLB-200 distilled 600M (tradutor)** | **CC-BY-NC-4.0** | **NÃO: somente uso não comercial** |

> O NLLB-200 é distribuído num pacote separado (`...modelos-traducao-NC...`) justamente para que quem usa o app comercialmente possa deixá-lo de fora. Sem ele, a aba Tradutor não funciona e a aba Multimodal volta a traduzir com o LLM de chat.

## Modelos (camada GPU, `gpu/models`, baixados por `npm run gpu:setup`)

| Modelo | Licença |
|---|---|
| Foundation-Sec 1.1 8B Instruct (Cisco) | "other" no Hugging Face: leia o cartão do modelo |
| Qwen3 8B | Apache-2.0 |
| Qwen2.5-Coder 14B / 7B | Apache-2.0 |

## Programas e bibliotecas

| Item | Licença |
|---|---|
| llama.cpp | MIT |
| Transformers.js e ONNX Runtime Web | Apache-2.0 / MIT |
| Tesseract.js | Apache-2.0 |
| PDF.js | Apache-2.0 |
| marked | MIT |
| DOMPurify | Apache-2.0 / MPL-2.0 |
| MiniSearch | MIT |
| idb-keyval | Apache-2.0 |
| Node.js (`runtime/node.exe`, só nos pacotes de release) | MIT e licenças de terceiros: https://github.com/nodejs/node/blob/main/LICENSE |
| NVIDIA CUDA runtime (DLLs em `gpu/bin`, só no pacote GPU) | Licença de uso e redistribuição da NVIDIA (CUDA EULA) |

Os modelos podem errar. Conteúdo de primeiros socorros e de segurança é um **auxílio**, não substitui profissional habilitado.
