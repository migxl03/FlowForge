// Historia en toma continua: «Mantener colores entre escenas». Cada escena arranca del último
// fotograma de la anterior y el modelo de vídeo pierde/desvía un poco el color en cada paso; tras
// muchas escenas se acumula (más frío, lavado). Antes de usar el fotograma se acercan su tono y
// saturación GENERALES a los de la foto de la escena 1 (canales a/b de Lab, media y desviación).
// La luz (L) NO se toca: brillo y contraste cambian sobre todo con el encuadre (un primer plano del
// traje negro es más oscuro) y corregirlos se notaba como un salto en el corte (prueba 28-oct).
// No toca formas ni poses: la continuidad no cambia.

// Cuánto se corrige en cada paso (1 = igualar del todo), dentro de los topes de abajo.
export const COLOR_STRENGTH = 0.9;
// Tope del cambio de tono medio por escena (unidades Lab): lo que Omni pierde en un vídeo es ~1–2;
// un cambio mayor es del contenido (otro encuadre/luz) y no se fuerza de golpe.
export const MAX_COLOR_SHIFT = 3;
// Límites del cambio de saturación por escena.
export const SAT_SCALE = { min: 0.85, max: 1.2 };
// Distancia de tono (a/b) a la foto 1 a partir de la cual es un cambio de ambiente BUSCADO (noche,
// otro lugar, otro filtro) y no se corrige nada. El desvío de Omni en las pruebas quedó en 2–5;
// un atardecer que Omni metió en una escena de playa quedó en 7,7 (prueba 28-oct): no debe tocarse.
export const MAX_DRIFT = 6;
// Muestras como máximo para las estadísticas (la corrección se aplica a TODOS los píxeles).
const MAX_SAMPLES = 250000;

const LIN = new Float64Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  LIN[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
const XN = 0.95047, ZN = 1.08883;
const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
const finv = (t) => { const t3 = t * t * t; return t3 > 0.008856 ? t3 : (t - 16 / 116) / 7.787; };
const toByte = (c) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255);
};

// Píxel RGBA (índice i) → Lab en out[0..2].
function lab(d, i, out) {
  const r = LIN[d[i]], g = LIN[d[i + 1]], b = LIN[d[i + 2]];
  const fx = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / XN);
  const fy = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b);
  const fz = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / ZN);
  out[0] = 116 * fy - 16;
  out[1] = 500 * (fx - fy);
  out[2] = 200 * (fy - fz);
}

// Media y desviación de L, a, b de una imagen RGBA (Uint8ClampedArray).
export function colorStats(data) {
  const pixels = Math.floor(data.length / 4);
  const step = Math.max(1, Math.floor(pixels / MAX_SAMPLES));
  const sum = [0, 0, 0], sq = [0, 0, 0], p = [0, 0, 0];
  let n = 0;
  for (let k = 0; k < pixels; k += step) {
    lab(data, k * 4, p);
    for (let c = 0; c < 3; c++) { sum[c] += p[c]; sq[c] += p[c] * p[c]; }
    n++;
  }
  const mean = sum.map((s) => (n ? s / n : 0));
  const std = sq.map((s, c) => (n ? Math.sqrt(Math.max(0, s / n - mean[c] * mean[c])) : 0));
  return { mean, std };
}

// Acerca los colores de `data` (RGBA, se modifica en sitio) a las estadísticas `ref` con la fuerza dada.
export function matchColors(data, ref, strength = COLOR_STRENGTH) {
  if (!(strength > 0)) return data;
  const s = Math.min(1, strength);
  const src = colorStats(data);
  if (Math.hypot(ref.mean[1] - src.mean[1], ref.mean[2] - src.mean[2]) > MAX_DRIFT) return data;
  const shift = [src.mean[0], 0, 0], scale = [1, 1, 1]; // L (luz) tal cual
  for (let c = 1; c < 3; c++) {
    const move = s * (ref.mean[c] - src.mean[c]);
    shift[c] = src.mean[c] + Math.max(-MAX_COLOR_SHIFT, Math.min(MAX_COLOR_SHIFT, move));
    const targetStd = src.std[c] + s * (ref.std[c] - src.std[c]);
    scale[c] = src.std[c] > 0.5 ? Math.min(SAT_SCALE.max, Math.max(SAT_SCALE.min, targetStd / src.std[c])) : 1;
  }
  const p = [0, 0, 0];
  for (let i = 0; i + 3 < data.length; i += 4) {
    lab(data, i, p);
    const L = p[0];
    const A = (p[1] - src.mean[1]) * scale[1] + shift[1];
    const B = (p[2] - src.mean[2]) * scale[2] + shift[2];
    const fy = (L + 16) / 116;
    const x = XN * finv(fy + A / 500), y = finv(fy), z = ZN * finv(fy - B / 200);
    data[i] = toByte(3.2404542 * x - 1.5371385 * y - 0.4985314 * z);
    data[i + 1] = toByte(-0.969266 * x + 1.8760108 * y + 0.041556 * z);
    data[i + 2] = toByte(0.0556434 * x - 0.2040259 * y + 1.0572252 * z);
  }
  return data;
}

// Navegador (service worker): corrige el fotograma (Blob) con la foto modelo (Blob) → Blob JPEG.
const REF_SIDE = 512; // la foto modelo solo aporta estadísticas: basta pequeña

export async function matchFrameColors(frameBlob, refBlob, strength = COLOR_STRENGTH) {
  const ref = await createImageBitmap(refBlob);
  const k = Math.min(1, REF_SIDE / Math.max(ref.width, ref.height));
  const rc = new OffscreenCanvas(Math.max(1, Math.round(ref.width * k)), Math.max(1, Math.round(ref.height * k)));
  const rctx = rc.getContext("2d");
  rctx.drawImage(ref, 0, 0, rc.width, rc.height);
  ref.close?.();
  const refStats = colorStats(rctx.getImageData(0, 0, rc.width, rc.height).data);

  const frame = await createImageBitmap(frameBlob);
  const fc = new OffscreenCanvas(frame.width, frame.height);
  const fctx = fc.getContext("2d");
  fctx.drawImage(frame, 0, 0);
  frame.close?.();
  const img = fctx.getImageData(0, 0, fc.width, fc.height);
  matchColors(img.data, refStats, strength);
  fctx.putImageData(img, 0, 0);
  return fc.convertToBlob({ type: "image/jpeg", quality: 0.95 });
}
