// Aviso de actividad inusual (0.6.2): «freno suave». Cuando Google Flow frena la cuenta, se recuerda el
// aviso y se recomienda esperar un tiempo que crece con los avisos del día (30 min → 2 h → hasta mañana).
// NO bloquea nada: el panel pide confirmación si se intenta generar antes de tiempo.
// Todo puro: el service worker guarda el estado en chrome.storage.local (BRAKE_KEY) y el panel lo pinta.

export const BRAKE_KEY = "faFlowBrake";
// Cuánto se ve «✓ Google Flow vuelve a funcionar» tras la primera generación buena.
export const RECOVERED_SHOW_MS = 5 * 60 * 1000;

const MIN = 60 * 1000;
const DEFAULT_WAITS = { waitMin: [30, 120], dayAfter: 3 };
const okMin = (v) => Number.isInteger(v) && v >= 5 && v <= 1440;

// Tiempos desde la configuración local (flow_brake = { wait_min: [30, 120], day_after: 3 }).
// Si algo no cuadra se usan TODOS los de serie.
export function brakeWaits(config) {
  const fb = config?.flow_brake;
  const w = fb?.wait_min;
  if (!Array.isArray(w) || w.length !== 2 || !w.every(okMin)) return { ...DEFAULT_WAITS, waitMin: [...DEFAULT_WAITS.waitMin] };
  if (!Number.isInteger(fb.day_after) || fb.day_after < 2 || fb.day_after > 10) return { ...DEFAULT_WAITS, waitMin: [...DEFAULT_WAITS.waitMin] };
  return { waitMin: [w[0], w[1]], dayAfter: fb.day_after };
}

const dayOf = (now) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const nextMidnight = (now) => {
  const d = new Date(now);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};
const valid = (s) => !!s && typeof s === "object" && Number.isInteger(s.hits) && s.hits > 0 &&
  Number.isFinite(s.lastAt) && Number.isFinite(s.until);

// Tiempo de espera del aviso n.º `hits` del día (ms), o null si toca «hasta mañana».
function waitMsFor(hits, waits) {
  if (hits >= waits.dayAfter) return null;
  return waits.waitMin[Math.min(hits, waits.waitMin.length) - 1] * MIN;
}

export function recordUnusual(state, now, waits, { afterIgnore = false } = {}) {
  const day = dayOf(now);
  const prev = valid(state) && state.day === day ? state.hits : 0;
  const hits = prev + 1;
  const ms = waitMsFor(hits, waits);
  return { day, hits, lastAt: now, until: ms == null ? nextMidnight(now) : now + ms, ignored: false, recoveredAt: null, afterIgnore };
}

// Primera generación buena tras un aviso (sin aviso o ya recuperado: null, no hay nada que guardar).
export function recordSuccess(state, now) {
  if (!valid(state) || state.recoveredAt) return null;
  return { ...state, recoveredAt: now };
}

export function markIgnored(state, now) {
  return valid(state) ? { ...state, ignored: true, ignoredAt: now } : state;
}

export function brakePhase(state, now) {
  if (!valid(state)) return null;
  if (state.recoveredAt) return now - state.recoveredAt < RECOVERED_SHOW_MS ? { phase: "recovered" } : null;
  // Reloj atrasado (se corrigió la hora): no se sabe cuánto pasó de verdad; mejor «listo» que una
  // cuenta atrás congelada durante horas (revisión 30-oct).
  if (now < state.lastAt) return { phase: "ready", level: state.hits };
  if (now < state.until) return { phase: "wait", level: state.hits, remainingMs: state.until - now, sinceMs: now - state.lastAt };
  return { phase: "ready", level: state.hits };
}

// «29 min», «2 h», «1 h 5 min».
function fmt(ms) {
  const m = Math.max(1, Math.ceil(ms / MIN));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

export function brakeText(p) {
  if (!p) return "";
  if (p.phase === "ready") return "Ya puedes intentarlo de nuevo. Pulsa una sola vez.";
  if (p.phase === "recovered") return "✓ Google Flow vuelve a funcionar con normalidad.";
  const which = p.level === 1 ? "" : ` (aviso ${p.level} de hoy)`;
  const wait = p.level >= DEFAULT_WAITS.dayAfter && p.remainingMs > 2 * 60 * MIN
    ? "Lo mejor es dejarlo hasta mañana"
    : `Espera ${fmt(p.remainingMs)} sin generar`;
  return `Google Flow frenó tu cuenta por actividad inusual${which}. ${wait}: si reintentas antes, puede frenarla más tiempo. No se ha perdido nada.`;
}

export function confirmText(p) {
  if (!p || p.phase !== "wait") return "";
  // «hace» hacia abajo y lo que falta hacia arriba (si no, «hace 1 min» + «2 min más» en un aviso de 2 min).
  const ago = p.sinceMs < MIN ? "menos de 1 min" : fmt(Math.floor(p.sinceMs / MIN) * MIN);
  return `Google Flow frenó tu cuenta hace ${ago}. Si reintentas ahora puede frenarla más tiempo. ` +
    `Te recomendamos esperar ${fmt(p.remainingMs)} más.`;
}
