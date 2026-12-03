// Aviso de rechazos por políticas (0.6.4). Muchos prompts rechazados por Google en un día suelen acabar en
// «actividad inusual» aunque se haya generado poco (cliente 2026-11-05: ~30 rechazos en 5 días y luego freno).
// Se avisa ANTES: amarillo con 3 rechazos en el día, naranja con 5 (y el lote se pausa a los 5, 8, 11…).
// Todo puro: el service worker guarda el estado en chrome.storage.local (REJECT_KEY) y el panel lo pinta.

export const REJECT_KEY = "faFlowRejections";
const WARN_AT = 3;
const DANGER_AT = 5;
const PAUSE_EVERY = 3; // tras la primera pausa (5), otra cada 3 rechazos más

const dayOf = (now) => {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const valid = (s) => !!s && typeof s === "object" && typeof s.day === "string" && Number.isInteger(s.count) && s.count > 0;

export function recordRejection(state, now) {
  const day = dayOf(now);
  const prev = valid(state) && state.day === day ? state.count : 0;
  return { day, count: prev + 1, lastAt: now };
}

export function rejectionLevel(state, now) {
  if (!valid(state) || state.day !== dayOf(now) || state.count < WARN_AT) return null;
  return { level: state.count >= DANGER_AT ? 2 : 1, count: state.count };
}

// ¿Este rechazo (n.º count del día) pausa el lote?
export function rejectionPauses(count) {
  return Number.isInteger(count) && count >= DANGER_AT && (count - DANGER_AT) % PAUSE_EVERY === 0;
}

export function rejectionText(p) {
  if (!p) return "";
  if (p.level === 1) {
    return `Google rechazó ${p.count} prompts hoy por sus políticas de contenido. Antes de repetir, cambia las palabras ` +
      "sensibles (violencia, peleas, armas, ropa reveladora…). Si se acumulan muchos rechazos, Google puede frenar tu cuenta por «actividad inusual».";
  }
  return `Google rechazó ${p.count} prompts hoy: tu cuenta está en riesgo de que Google la frene. ` +
    "Revisa los prompts rechazados y cambia el texto antes de repetirlos.";
}

export function rejectionPauseText(count) {
  return `Google rechazó ${count} prompts hoy por sus políticas. Lote en pausa para proteger tu cuenta: cambia los prompts ` +
    "rechazados y pulsa Iniciar para seguir (si no los cambias, Google podría frenar tu cuenta).";
}
