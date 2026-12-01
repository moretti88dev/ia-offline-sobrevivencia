// Configuração central dos modelos. Usado pelo navegador E pelos scripts Node (download/verify).
// tier: "core" = baixado por padrão | "full" = baixado com --full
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

export const DTYPE_SUFFIX = { q4: '_q4', q8: '_quantized', fp16: '_fp16', q4f16: '_q4f16', fp32: '' };
