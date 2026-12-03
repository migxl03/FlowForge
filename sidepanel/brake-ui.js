// Aviso de actividad inusual (0.6.2): aviso común a las tres pantallas y ventana de confirmación si se
// intenta mandar trabajo a Flow antes del tiempo recomendado. NO bloquea: «Reintentar igualmente» sigue.
// El estado lo escribe el service worker (faFlowBrake); aquí solo se lee y se pinta (siempre como texto).
import { MSG } from "../shared/messages.js";
import { BRAKE_KEY, brakePhase, brakeText, confirmText } from "../shared/flow-brake.js";

const TICK_MS = 30 * 1000; // la cuenta atrás se refresca cada 30 s

export function mountBrake({ banner, dialog, send }) {
  let state = null;
  let timer = null;

  function paint() {
    const p = brakePhase(state, Date.now());
    banner.hidden = !p;
    if (!p) return;
    banner.className = `brake brake-${p.phase}`;
    banner.querySelector(".brake-head").textContent =
      p.phase === "wait" ? "Google Flow frenó tu cuenta" : p.phase === "ready" ? "Ya puedes continuar" : "Todo bien";
    banner.querySelector(".brake-text").textContent = brakeText(p);
  }

  async function load() {
    const got = await chrome.storage.local.get(BRAKE_KEY).catch(() => ({}));
    state = got?.[BRAKE_KEY] ?? null;
    paint();
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes[BRAKE_KEY]) return;
    state = changes[BRAKE_KEY].newValue ?? null;
    paint();
  });
  timer = setInterval(paint, TICK_MS);
  load();

  // true = seguir con la orden. Sin aviso en curso no pregunta nada.
  async function confirmIfBraked() {
    await load();
    const p = brakePhase(state, Date.now());
    if (p?.phase !== "wait") return true;
    dialog.querySelector("#brakeConfirmText").textContent = confirmText(p);
    dialog.hidden = false;
    const wait = dialog.querySelector("#brakeWait");
    const go = dialog.querySelector("#brakeGo");
    wait.focus();
    const ok = await new Promise((resolve) => {
      wait.onclick = () => resolve(false);
      go.onclick = () => resolve(true);
    });
    dialog.hidden = true;
    if (ok) await send({ type: MSG.BRAKE_IGNORED }).catch(() => {});
    return ok;
  }

  return { confirmIfBraked, stop: () => clearInterval(timer) };
}
