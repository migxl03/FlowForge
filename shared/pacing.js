// Pausa entre generaciones con un mínimo y algo de azar: un ritmo exacto y rápido es lo que
// dispara el aviso de "actividad inusual" de Google Flow. Nano Banana Pro (el modelo más
// pesado, con el que se vio el aviso en 2026-10-02) lleva un mínimo mayor.
export const MIN_DELAY_SEC = 5;
export const PRO_MIN_DELAY_SEC = 8;
export const JITTER_SEC = 5;

// Descanso automático: tras cada REST_EVERY generaciones de un lote, REST_MS sin generar (las
// rachas largas sin parar son lo que más activa el freno de «actividad inusual» de Google).
export const REST_EVERY = 20;
export const REST_MS = 2 * 60 * 1000;
export function restDelayMs(generatedInBatch) {
  const n = Number(generatedInBatch) || 0;
  return n > 0 && n % REST_EVERY === 0 ? REST_MS : 0;
}

// Racha de generaciones seguidas para el descanso, guardada fuera del lote: antes la cuenta empezaba
// de cero en cada lote y quien encadenaba lotes cortos nunca descansaba (telemetría 24-27 oct). Si
// entre dos envíos pasan REST_MS o más, el usuario ya descansó por su cuenta y la racha vuelve a 1
// (sin esperas de más para quien genera con calma). `now` = momento del envío a Flow.
export function countStreak(streak, now) {
  const count = Number.isFinite(streak?.count) ? streak.count : 0;
  const lastAt = Number.isFinite(streak?.lastAt) ? streak.lastAt : null;
  const rested = lastAt == null || now - lastAt >= REST_MS;
  return { count: (rested ? 0 : count) + 1, lastAt: now };
}

// Texto del panel durante el descanso ("" si no hay descanso en curso).
export function restLabel(restUntil, now = Date.now()) {
  const left = Math.ceil((Number(restUntil) - now) / 1000);
  if (!restUntil || left <= 0) return "";
  return `Descansando… sigue en ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
}

export function isHeavyModel(model) {
  return /banana\s+pro/i.test(String(model ?? ""));
}

export function pacingDelayMs(userDelaySec, rand = Math.random(), model = "") {
  const min = isHeavyModel(model) ? PRO_MIN_DELAY_SEC : MIN_DELAY_SEC;
  const base = Math.max(Number(userDelaySec) || 0, min);
  const r = Math.min(Math.max(Number(rand) || 0, 0), 1);
  return Math.round((base + r * JITTER_SEC) * 1000);
}
