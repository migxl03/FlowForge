// Preparación de imágenes de referencia (en el panel): WebP de lado largo ≤ 2048 px,
// miniatura de 256 px y huella SHA-256 (8 hex) para nombrar el activo en Flow.

export const MAX_INPUT_BYTES = 15 * 1024 * 1024;
export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_SIDE = 2048;
const THUMB_SIDE = 256;
const QUALITY = 0.92;

export function fitWithin(width, height, max) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

export async function hash8(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function checkInputFile(file) {
  if (!ACCEPTED_TYPES.includes(file.type)) return "Formato no admitido: usa PNG, JPG o WebP";
  if (file.size > MAX_INPUT_BYTES) return "La imagen supera 15 MB";
  return null;
}

async function encode(bitmap, max) {
  if (!bitmap?.width || !bitmap?.height) throw new Error("La imagen no tiene dimensiones válidas");
  const { width, height } = fitWithin(bitmap.width, bitmap.height, max);
  if (width < 1 || height < 1) throw new Error("La imagen es demasiado pequeña");
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  return { blob: await canvas.convertToBlob({ type: "image/webp", quality: QUALITY }), width, height };
}

export async function prepareImage(file) {
  const error = checkInputFile(file);
  if (error) throw new Error(error);
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("No se pudo leer la imagen");
  }
  try {
    const main = await encode(bitmap, MAX_SIDE);
    const thumb = await encode(bitmap, THUMB_SIDE);
    const hash = await hash8(await main.blob.arrayBuffer());
    return { blob: main.blob, thumb: thumb.blob, hash, width: main.width, height: main.height };
  } finally {
    bitmap.close();
  }
}
