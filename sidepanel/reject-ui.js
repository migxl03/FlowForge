// Aviso de rechazos por políticas (0.6.4): común a las tres pantallas. El estado lo escribe el service
// worker (faFlowRejections); aquí solo se lee y se pinta (siempre como texto). Desaparece al cambiar el día.
import { REJECT_KEY, rejectionLevel, rejectionText } from "../shared/flow-rejections.js";

const TICK_MS = 60 * 1000; // para que se quite solo a medianoche

export function mountRejections({ banner }) {
  let state = null;

  function paint() {
    const p = rejectionLevel(state, Date.now());
    banner.hidden = !p;
    if (!p) return;
    banner.className = `brake ${p.level === 2 ? "reject-danger" : "reject-warn"}`;
    banner.querySelector(".brake-head").textContent =
      p.level === 2 ? `Cuidado: ${p.count} prompts rechazados hoy` : `Google rechazó ${p.count} prompts hoy`;
    banner.querySelector(".brake-text").textContent = rejectionText(p);
  }

  chrome.storage.local.get(REJECT_KEY).then((got) => { state = got?.[REJECT_KEY] ?? null; paint(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[REJECT_KEY]) return;
    state = changes[REJECT_KEY].newValue ?? null;
    paint();
  });
  setInterval(paint, TICK_MS);
}
