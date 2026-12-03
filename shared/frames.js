// Foto→Vídeo (función 004): lógica pura. Cada imagen N se empareja con la línea N de prompts y
// genera UN vídeo con la imagen como primer fotograma (ver docs/superpowers/specs/2026-10-08-004-…).
import { parsePrompts, createItem } from "./queue-model.js";
import { FRAME_VIDEO_DAILY_LIMIT as PERSONAL_FRAME_VIDEO_LIMIT } from "./personal-limits.js";

export const MAX_FRAME_IMAGES = 50;
export const FRAME_VIDEO_DAILY_LIMIT = PERSONAL_FRAME_VIDEO_LIMIT;
export const FRAME_DRAFT_KEY = "faFrameDraft";

// Orden "humano" de nombres de archivo (img2 < img10), sin distinguir mayúsculas.
export function naturalCompare(a, b) {
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}
export function sortFilesByName(files) {
  return [...files].sort((a, b) => naturalCompare(a.name, b.name));
}

// Nombre del activo en Flow: sale del contenido (misma foto => mismo activo => se sube una vez).
export function frameAssetName(hash) {
  return `fv-${hash}.webp`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function pairStatus(imageCount, promptText) {
  const images = Number(imageCount) || 0;
  const prompts = parsePrompts(String(promptText ?? "")).length;
  if (!images) return { ok: false, images, prompts, message: "Añade al menos una imagen para generar vídeos." };
  if (!prompts) return { ok: false, images, prompts, message: "Añade al menos un prompt." };
  if (images !== prompts) {
    return {
      ok: false, images, prompts,
      message: `Tienes ${plural(images, "imagen", "imágenes")} y ${plural(prompts, "prompt", "prompts")}. Necesitas un prompt por cada imagen.`,
    };
  }
  return {
    ok: true, images, prompts,
    message: `${plural(images, "imagen", "imágenes")} · ${plural(prompts, "prompt", "prompts")} · ${plural(images, "vídeo", "vídeos")}`,
  };
}

export function buildPairs(images, promptText) {
  const lines = parsePrompts(String(promptText ?? ""));
  return images.map((image, i) => ({ index: i + 1, image, line: lines[i] ?? null }));
}

export function moveInList(list, index, delta) {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return [...list];
  const out = [...list];
  [out[index], out[to]] = [out[to], out[index]];
  return out;
}

export function newFrameItems(images, promptText) {
  const st = pairStatus(images.length, promptText);
  if (!st.ok) throw new Error(st.message);
  const lines = parsePrompts(String(promptText));
  return images.map((img, i) => ({
    ...createItem(lines[i], "video"),
    instr: null,
    frame: { imageKey: img.imageKey, hash: img.hash, name: frameAssetName(img.hash), fileName: img.fileName },
    failRounds: 0,
  }));
}

export function normalizeText(s) {
  return String(s ?? "").replace(/\s+/g, " ").trim();
}

// Verificación antes de pulsar Generar (nunca gastar créditos en una pareja equivocada).
export function frameCheck({ expectedId, actualId, expectedPrompt, actualPrompt, videoMode }) {
  if (!videoMode) return "modo-fotogramas-no-aplicado";
  if (!actualId) return "frame-no-aplicado";
  if (actualId !== expectedId) return "frame-equivocado";
  if (normalizeText(actualPrompt) !== normalizeText(expectedPrompt)) return "prompt-no-coincide";
  return null;
}

// Si no se pudo poner la imagen en «Iniciar», puede que Flow perdiera el activo: se olvida que estaba
// subido para que el siguiente intento lo compruebe y, si hace falta, lo vuelva a subir.
export function forgetAssetAfter(code) {
  return code === "frame-no-aplicado";
}

export function frameQuotaPauseMessage() {
  return `Has usado tus ${FRAME_VIDEO_DAILY_LIMIT} vídeos animados de hoy. Lote en pausa: vuelve mañana (los demás siguen en cola).`;
}

// Aviso del panel antes de añadir (null = se puede). remaining null = sin límite local.
export function frameQuotaWarning(count, remaining) {
  if (remaining == null || count <= remaining) return null;
  if (remaining <= 0) return `Has usado tus ${FRAME_VIDEO_DAILY_LIMIT} vídeos de hoy. Vuelve mañana.`;
  return remaining === 1
    ? "Hoy te queda 1 vídeo. Quita imágenes o vuelve mañana."
    : `Hoy te quedan ${remaining} vídeos. Quita imágenes o vuelve mañana.`;
}

// Qué imagen puso Flow respecto a lo que había en el selector (sin ids: solo números y sí/no), para la
// telemetría. lastPick[k]: nota de la elección de la ranura k; actualIds[k]: id que quedó puesto.
// 0.6.4: las notas de «sin-casilla / sin-buscador / sin-imagen» no traen sameIds y esto rompía con
// «reading 'includes'», tapando el error real (frame no aplicado) en Historia.
export function frameEvidence(lastPick, actualIds) {
  for (const k of [0, 1]) {
    const p = lastPick?.[k];
    const actual = actualIds?.[k];
    if (!p || !actual || !Array.isArray(p.sameIds) || (p.sameIds.includes(actual) && p.sameIds.length === 1)) continue;
    return {
      ranura: k, coincidencias: p.coincidencias, idsDistintos: p.idsDistintos, clase: p.clase, marcadoAntes: p.marcadoAntes,
      agregar: p.agregar, actualConMismoNombre: p.sameIds.includes(actual), actualEnLista: (p.allIds || []).includes(actual),
    };
  }
  const p = lastPick?.[0];
  return p ? { ranura: 0, etapa: p.etapa, buscados: p.buscados, coincidencias: p.coincidencias, marcadoAntes: p.marcadoAntes, agregar: p.agregar, clase: p.clase } : null;
}
