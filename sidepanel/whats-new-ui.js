// Cartel de novedades: se abre solo una vez por versión de novedades y desde «Novedades» del pie.
import { WHATS_NEW_VERSION, WHATS_NEW_KEY, shouldShowWhatsNew } from "../shared/whats-new.js";

export function mountWhatsNew({ root, openButton }) {
  // La versión se lee SOLA del manifest (antes estaba escrita a mano en el HTML y quedaba
  // desactualizada: el panel decía 0.5.0 aunque chrome://extensions ya mostraba la nueva).
  const version = chrome.runtime.getManifest().version;
  openButton.textContent = "Novedades de la " + version;
  root.querySelectorAll(".wn-ver").forEach((el) => { el.textContent = version; });
  const verTitle = root.querySelector(".wn-ver-title");
  if (verTitle) verTitle.textContent = version + ":";
  const start = root.querySelector("#whatsNewStart");
  const show = () => {
    root.hidden = false;
    root.querySelector(".wn-scroll").scrollTop = 0;
    start.focus();
  };
  const close = () => {
    root.hidden = true;
    chrome.storage.local.set({ [WHATS_NEW_KEY]: WHATS_NEW_VERSION }); // visto: no vuelve hasta otra versión
  };
  start.onclick = close;
  openButton.onclick = show;
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !root.hidden) close();
  });
  chrome.storage.local.get(WHATS_NEW_KEY).then((o) => {
    if (shouldShowWhatsNew(o[WHATS_NEW_KEY])) show();
  });
}
