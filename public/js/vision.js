// VISÃO COMPUTACIONAL EM JS PURO (sem IA e sem rede): comparar imagens, achar regiões diferentes e desenhar resultados.
// Usado pela aba Anomalias. Funções que recebem/devolvem <canvas> para facilitar o desenho na tela.

// Converte um arquivo de imagem em canvas, reduzindo para no máximo maxSide pixels (menos pixels = análise mais rápida). forceSize obriga um tamanho exato.
export async function blobToCanvas(blob, maxSide = 640, forceSize) {
  const bmp = await createImageBitmap(blob);
  let w, h;
  if (forceSize) ({ w, h } = forceSize);
  else {
    const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
    w = Math.max(1, Math.round(bmp.width * s));
    h = Math.max(1, Math.round(bmp.height * s));
  }
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(bmp, 0, 0, w, h);
  bmp.close?.();
  return c;
}

export const canvasToBlob = (c, type = 'image/jpeg', q = 0.92) => new Promise((r) => c.toBlob(r, type, q));

// Suavização (blur) por média em caixa, usando soma acumulada: custo O(n) independente do raio.
// Suavizar antes de comparar evita que ruído de câmera e pequenas vibrações virem "anomalias".
function boxBlur(src, w, h, r) {
  if (r < 1) return src;
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  const P = new Float64Array(Math.max(w, h) + 1);
  for (let y = 0; y < h; y++) {
    P[0] = 0;
    for (let x = 0; x < w; x++) P[x + 1] = P[x] + src[y * w + x];
    for (let x = 0; x < w; x++) {
      const a = Math.max(0, x - r), b = Math.min(w - 1, x + r);
      tmp[y * w + x] = (P[b + 1] - P[a]) / (b - a + 1);
    }
  }
  for (let x = 0; x < w; x++) {
    P[0] = 0;
    for (let y = 0; y < h; y++) P[y + 1] = P[y] + tmp[y * w + x];
    for (let y = 0; y < h; y++) {
      const a = Math.max(0, y - r), b = Math.min(h - 1, y + r);
      out[y * w + x] = (P[b + 1] - P[a]) / (b - a + 1);
    }
  }
  return out;
}

function channels(canvas) {
  const { width: w, height: h } = canvas;
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const ch = [new Float32Array(w * h), new Float32Array(w * h), new Float32Array(w * h)];
  for (let i = 0, p = 0; i < d.length; i += 4, p++) { ch[0][p] = d[i]; ch[1][p] = d[i + 1]; ch[2][p] = d[i + 2]; }
  return ch;
}

const mean = (a) => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i]; return s / a.length; };

// Mediana: valor do meio. Ao contrário da média, quase não é afetada por valores extremos (as próprias anomalias).
function median(a) {
  const s = Float32Array.from(a).sort();
  return s[s.length >> 1];
}

/** Componentes conectados (4-vizinhos) de uma máscara binária. */
// Agrupa pixels vizinhos marcados em "regiões" (flood fill iterativo com pilha: não estoura a pilha de chamadas em imagens grandes). Descarta regiões menores que minArea.
export function regionsFromMask(mask, w, h, minArea) {
  const seen = new Uint8Array(w * h), regions = [], stack = [];
  for (let s = 0; s < mask.length; s++) {
    if (!mask[s] || seen[s]) continue;
    let area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const p = stack.pop(), x = p % w, y = (p / w) | 0;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (x < w - 1 && mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (y > 0 && mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (y < h - 1 && mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
    if (area >= minArea) regions.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area });
  }
  return regions.sort((a, b) => b.area - a.area);
}

/**
 * Compara imagem de teste com referência (mesma cena). Compensa diferenças globais de exposição.
 * sensitivity 1..100 (maior = detecta diferenças menores); blur = raio de suavização em px.
 */
export function pixelDiff(refCanvas, testCanvas, { sensitivity = 60, blur = 3, minAreaPct = 0.15 } = {}) {
  const { width: w, height: h } = refCanvas;
  const A = channels(refCanvas), B = channels(testCanvas);
  // Normalização de exposição por canal (ganho médio)
  for (let c = 0; c < 3; c++) {
    const ma = mean(A[c]), mb = mean(B[c]) || 1, g = Math.min(2, Math.max(0.5, ma / mb));
    for (let i = 0; i < B[c].length; i++) B[c][i] = Math.min(255, B[c][i] * g);
  }
  const Ab = A.map((x) => boxBlur(x, w, h, blur)), Bb = B.map((x) => boxBlur(x, w, h, blur));
  const heat = new Float32Array(w * h);
  for (let i = 0; i < heat.length; i++) {
    const dr = Ab[0][i] - Bb[0][i], dg = Ab[1][i] - Bb[1][i], db = Ab[2][i] - Bb[2][i];
    heat[i] = Math.sqrt(dr * dr + dg * dg + db * db) / 441.67; // 0..1
  }
  // limiar: sensibilidade do usuário, nunca abaixo do piso de ruído (mediana + 4·MAD)
  const med = median(heat);
  const dev = new Float32Array(heat.length);
  for (let i = 0; i < heat.length; i++) dev[i] = Math.abs(heat[i] - med);
  // Piso de ruído estatístico: mediana + 4 x MAD (desvio absoluto mediano). O limiar nunca fica abaixo disso, mesmo com sensibilidade alta.
  const noiseFloor = med + 4 * 1.4826 * median(dev);
  const threshold = Math.max(0.3 - 0.0028 * sensitivity, noiseFloor);
  const mask = new Uint8Array(heat.length);
  for (let i = 0; i < heat.length; i++) mask[i] = heat[i] > threshold ? 1 : 0;
  const regions = regionsFromMask(mask, w, h, Math.max(8, Math.round(w * h * (minAreaPct / 100))));
  const covered = regions.reduce((s, r) => s + r.area, 0);
  return { w, h, heat, threshold, regions, scorePct: (covered / (w * h)) * 100 };
}

/** Desenha imagem base + mapa de calor + caixas em um novo canvas. */
// Desenha a imagem, o mapa de calor (vermelho translúcido onde a diferença passa do limiar) e as caixas das regiões.
export function renderOverlay(base, { heat, w, h, threshold, regions } = {}, { showHeat = true, color = '255,64,32' } = {}) {
  const out = document.createElement('canvas');
  out.width = base.width; out.height = base.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(base, 0, 0);
  if (showHeat && heat) {
    const ov = document.createElement('canvas');
    ov.width = w; ov.height = h;
    const octx = ov.getContext('2d'), img = octx.createImageData(w, h);
    const scale = 1 / Math.max(threshold * 2.5, 1e-3);
    for (let i = 0; i < heat.length; i++) {
      const v = heat[i] > threshold ? Math.min(1, heat[i] * scale) : 0;
      img.data[i * 4] = 255; img.data[i * 4 + 1] = 80 * (1 - v); img.data[i * 4 + 2] = 20;
      img.data[i * 4 + 3] = v * 170;
    }
    octx.putImageData(img, 0, 0);
    ctx.drawImage(ov, 0, 0, out.width, out.height);
  }
  drawBoxes(ctx, regions?.map((r) => ({ ...r, sx: out.width / (w || out.width), sy: out.height / (h || out.height) })) || [], color);
  return out;
}

export function drawBoxes(ctx, boxes, color = '255,64,32', labelOf) {
  ctx.lineWidth = Math.max(2, ctx.canvas.width / 300);
  ctx.font = `${Math.max(12, ctx.canvas.width / 45)}px system-ui, sans-serif`;
  boxes.forEach((r, i) => {
    const sx = r.sx ?? 1, sy = r.sy ?? 1;
    ctx.strokeStyle = `rgb(${color})`;
    ctx.strokeRect(r.x * sx, r.y * sy, r.w * sx, r.h * sy);
    const label = labelOf?.(r, i);
    if (label) {
      const tw = ctx.measureText(label).width + 8, th = parseInt(ctx.font, 10) + 6;
      const ly = Math.max(0, r.y * sy - th);
      ctx.fillStyle = `rgb(${color})`;
      ctx.fillRect(r.x * sx, ly, tw, th);
      ctx.fillStyle = '#000';
      ctx.fillText(label, r.x * sx + 4, ly + th - 6);
    }
  });
}

/** Divide o canvas em grade g×g. */
// Corta o canvas numa grade g x g. Cada pedaço (tile) é analisado separadamente pela IA para localizar ONDE está a anomalia.
export function splitTiles(canvas, g) {
  const tw = Math.floor(canvas.width / g), th = Math.floor(canvas.height / g), tiles = [];
  for (let j = 0; j < g; j++) {
    for (let i = 0; i < g; i++) {
      const c = document.createElement('canvas');
      c.width = tw; c.height = th;
      c.getContext('2d').drawImage(canvas, i * tw, j * th, tw, th, 0, 0, tw, th);
      tiles.push({ canvas: c, x: i * tw, y: j * th, w: tw, h: th });
    }
  }
  return tiles;
}

/** Pinta cada tile conforme score 0..1 (>= threshold fica marcado). */
export function renderTileHeat(base, tiles, scores, threshold) {
  const out = document.createElement('canvas');
  out.width = base.width; out.height = base.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(base, 0, 0);
  const max = Math.max(...scores, threshold * 1.0001);
  tiles.forEach((t, i) => {
    const s = scores[i];
    if (s >= threshold) {
      const a = 0.15 + 0.5 * Math.min(1, (s - threshold) / Math.max(max - threshold, 1e-6));
      ctx.fillStyle = `rgba(255,64,32,${a})`;
      ctx.fillRect(t.x, t.y, t.w, t.h);
      ctx.strokeStyle = 'rgb(255,64,32)';
      ctx.lineWidth = Math.max(2, out.width / 300);
      ctx.strokeRect(t.x, t.y, t.w, t.h);
    }
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.font = `${Math.max(11, out.width / 50)}px ui-monospace, monospace`;
    const txt = (s * 100).toFixed(0);
    ctx.strokeText(txt, t.x + 4, t.y + parseInt(ctx.font, 10) + 2);
    ctx.fillText(txt, t.x + 4, t.y + parseInt(ctx.font, 10) + 2);
  });
  return out;
}
