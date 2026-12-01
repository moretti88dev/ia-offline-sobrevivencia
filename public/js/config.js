// CONFIGURAÇÃO CENTRAL DOS MODELOS.
// Este arquivo é lido pelo NAVEGADOR e pelos scripts Node (download/verify): por isso é só dados, sem usar APIs do browser.
// Para adicionar um modelo: crie uma entrada aqui e rode "npm run models" (ou "npm run gpu:setup" para a camada GPU).
// Modelos do MODO LEVE (Transformers.js, rodam no navegador, inclusive no celular). Campos:
//   label       nome mostrado na interface
//   repo        repositório no Hugging Face (vira a pasta public/models/<repo>)
//   dtype       precisão/quantização: q4 = 4 bits (menor e mais rápido), q8 = 8 bits. Pode ser por componente.
//   components  quais arquivos .onnx baixar (um modelo pode ter vários: encoder, decoder, etc.)
//   tier        "core" = baixado sempre; "full" = só com --full
export const MODELS = {
  llm: {
    label: 'Qwen2.5 0.5B Instruct (chat / RAG)',
    repo: 'onnx-community/Qwen2.5-0.5B-Instruct',
    dtype: 'q4',
    components: ['model'],
    tier: 'core',
  },
  llmLarge: {
    label: 'Gemma 3 1B Instruct (chat, mais preciso, melhor PT)',
    repo: 'onnx-community/gemma-3-1b-it-ONNX-GQA',
    dtype: 'q4',
    components: ['model'],
    tier: 'full',
  },
  vlm: {
    label: 'SmolVLM 256M (imagem → texto)',
    repo: 'HuggingFaceTB/SmolVLM-256M-Instruct',
    dtype: { embed_tokens: 'q4', vision_encoder: 'q4', decoder_model_merged: 'q4' },
    components: ['embed_tokens', 'vision_encoder', 'decoder_model_merged'],
    tier: 'core',
  },
  asr: {
    label: 'Whisper Tiny (áudio → texto)',
    repo: 'onnx-community/whisper-tiny',
    dtype: 'q8',
    components: ['encoder_model', 'decoder_model_merged'],
    tier: 'core',
  },
  asrBase: {
    label: 'Whisper Base (áudio → texto, melhor em PT)',
    repo: 'onnx-community/whisper-base',
    dtype: 'q8',
    components: ['encoder_model', 'decoder_model_merged'],
    tier: 'full',
  },
  clip: {
    label: 'CLIP ViT-B/32 (anomalias semânticas)',
    repo: 'Xenova/clip-vit-base-patch32',
    dtype: 'q8',
    components: ['model', 'vision_model'],
    tier: 'core',
  },
  detr: {
    label: 'DETR ResNet-50 (detecção de objetos)',
    repo: 'Xenova/detr-resnet-50',
    dtype: 'q8',
    components: ['model'],
    tier: 'core',
  },
  nllb: {
    label: 'NLLB-200 600M (tradutor offline, 200 idiomas)',
    repo: 'Xenova/nllb-200-distilled-600M',
    dtype: 'q8',
    components: ['encoder_model', 'decoder_model_merged'],
    tier: 'core',
  },
  embed: {
    label: 'Multilingual E5 Small (busca semântica PT)',
    repo: 'Xenova/multilingual-e5-small',
    dtype: 'q8',
    components: ['model'],
    tier: 'core',
  },
};

// Sufixo que cada dtype tem no NOME do arquivo .onnx (ex.: model_q4.onnx, encoder_model_quantized.onnx).
export const DTYPE_SUFFIX = { q4: '_q4', q8: '_quantized', fp16: '_fp16', q4f16: '_q4f16', fp32: '' };

// ---------------------------------------------------------------------
// Camada GPU (llama.cpp + CUDA), pensada para uma RTX 3060 de 12 GB.
// Os modelos da pasta /models (Transformers.js) continuam sendo o modo leve (celular / consulta simples).
// tier: "core" = baixado por padrão | "extra" = só com --all
// ---------------------------------------------------------------------
// O que significam ctx e kvq8: ctx = contexto em tokens; kvq8 = comprimir o cache de contexto para economizar VRAM.
export const GPU = {
  llamaTag: 'b12500', // versão fixa do llama.cpp (build CUDA 12.4 para Windows)
  port: 8081,
  models: {
    sec: {
      label: 'Foundation-Sec 1.1 8B (Cisco) — cibersegurança',
      repo: 'fdtn-ai/Foundation-Sec-1.1-8B-Instruct-Q4_K_M-GGUF',
      file: 'foundation-sec-1.1-8b-instruct-q4_k_m.gguf',
      ctx: 16384, kvq8: false, tier: 'core', gb: 4.9,
      about: 'Especializado em segurança: MITRE ATT&CK, CVE/CWE, SOC, resposta a incidentes, inteligência de ameaças.',
    },
    qwen3: {
      label: 'Qwen3 8B — raciocínio geral (redes, OSINT)',
      repo: 'Qwen/Qwen3-8B-GGUF',
      file: 'Qwen3-8B-Q4_K_M.gguf',
      ctx: 16384, kvq8: false, tier: 'core', gb: 5.0, thinking: true,
      about: 'Generalista com modo de raciocínio. Bom para redes, metodologia OSINT, análise de logs e planejamento.',
    },
    coder: {
      label: 'Qwen2.5-Coder 14B — AppSec / revisão de código',
      repo: 'Qwen/Qwen2.5-Coder-14B-Instruct-GGUF',
      file: 'qwen2.5-coder-14b-instruct-q4_k_m.gguf',
      ctx: 8192, kvq8: true, tier: 'core', gb: 9.0,
      about: 'Revisão de código, OWASP Top 10, SAST manual, threat modeling, regras Sigma/YARA/Semgrep. Usa ~10-11 GB de VRAM.',
    },
    coder7: {
      label: 'Qwen2.5-Coder 7B — AppSec leve (GPUs de 8 GB)',
      repo: 'Qwen/Qwen2.5-Coder-7B-Instruct-GGUF',
      file: 'qwen2.5-coder-7b-instruct-q4_k_m.gguf',
      ctx: 16384, kvq8: false, tier: 'extra', gb: 4.7,
      about: 'Versão menor do Coder para placas de 8 GB.',
    },
  },
};
