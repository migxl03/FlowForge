// 0.8.26: helpers DOM compartidos por flow-agent, flow-refs y flow-frames.
// Visibilidad real (no solo presencia), teclas/gestos de confianza vía background, overlays
// bloqueantes del panel de ajustes y localización del popover/selector de activos vivo.
import { SELECTORS } from "./selectors.js";
import { MSG } from "../shared/messages.js";
import { assetNameFromItemText, classifyComposer, isAgentChipOn, isDirectSurface } from "../shared/flow-options.js";

// Un elemento oculto (hidden, display:none, visibility:hidden, opacity:0, rect 0x0) o
// desconectado NO está visible. Un input[type=file] oculto se localiza a propósito sin
// pasar por aquí (ver popoverFileInput).
export function isVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.hasAttribute?.("hidden") || el.hidden) return false;
  if (el.closest?.("[hidden]")) return false;
  let cs;
  try { cs = getComputedStyle(el); } catch { return false; }
  if (!cs || cs.display === "none" || cs.visibility === "hidden" || cs.visibility === "collapse") return false;
  if (cs.opacity !== "" && Number(cs.opacity) === 0) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export function visibleAll(selector, root = document) {
  if (!selector || !root?.querySelectorAll) return [];
  return [...root.querySelectorAll(selector)].filter(isVisible);
}

export function iconTexts(el) {
  return [...(el?.querySelectorAll?.("mat-icon, .google-symbols, .material-symbols-outlined") || [])]
    .map((i) => String(i.textContent ?? "").trim());
}
export function iconText(el) {
  return iconTexts(el)[0] || "";
}
export function hasLigature(el, name) {
  return iconTexts(el).includes(name);
}

// --- Teclas / texto de confianza (CDP vía background; fallback DOM si falla) ---------------
// El background solo acepta «/» y «Escape» (allowlist) y solo desde una pestaña de Flow.
const KEY_DEFS = {
  "/": { key: "/", code: "Slash", keyCode: 191, text: "/", unmodifiedText: "/" },
  "Escape": { key: "Escape", code: "Escape", keyCode: 27 },
};
export function requestTrustedKey(key) {
  if (!KEY_DEFS[key]) return Promise.resolve({ ok: false, error: "tecla-no-permitida" });
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: MSG.TRUSTED_KEY, key }, (resp) =>
        resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp));
    } catch (e) {
      resolve({ ok: false, error: e?.message || String(e) });
    }
  });
}

export function requestTrustedClickAt(x, y) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(
        { type: MSG.TRUSTED_CLICK, x: Math.round(x), y: Math.round(y) },
        (resp) => resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp),
      );
    } catch (e) {
      resolve({ ok: false, error: e?.message || String(e) });
    }
  });
}
export async function trustedClickElement(el) {
  if (!el || !el.isConnected || !isVisible(el)) return { ok: false, error: "elemento-no-visible" };
  const r = el.getBoundingClientRect();
  return requestTrustedClickAt(r.x + r.width / 2, r.y + r.height / 2);
}

// Fallback cuando el background no puede usar CDP: keydown/keyup sintéticos y, para «/»,
// inserción real en el editor (execCommand insertText dispara input/beforeinput como el teclado).
export function fallbackKey(key, target = null) {
  const def = KEY_DEFS[key];
  if (!def) return { ok: false, trusted: false, error: "tecla-no-permitida" };
  const el = target || (document.activeElement && document.activeElement !== document.body ? document.activeElement : null) ||
    document.querySelector(SELECTORS.promptInput) || document.body;
  try { el.focus?.({ preventScroll: true }); } catch {}
  const init = { key: def.key, code: def.code, keyCode: def.keyCode, which: def.keyCode, bubbles: true, cancelable: true };
  try { el.dispatchEvent(new KeyboardEvent("keydown", init)); } catch {}
  let inserted = false;
  if (key === "/") {
    try {
      if (el.isContentEditable || el.closest?.("[contenteditable='true']")) inserted = !!document.execCommand("insertText", false, "/");
      else if (typeof HTMLInputElement !== "undefined" && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) {
        el.value = String(el.value || "") + "/";
        el.dispatchEvent(new Event("input", { bubbles: true }));
        inserted = true;
      }
    } catch { inserted = false; }
  }
  try { el.dispatchEvent(new KeyboardEvent("keyup", init)); } catch {}
  return { ok: key === "Escape" || inserted, trusted: false, fallback: true, inserted };
}

export async function pressTrustedKey(key, { target = null } = {}) {
  const resp = await requestTrustedKey(key);
  if (resp?.ok) return { ok: true, trusted: true };
  const fb = fallbackKey(key, target);
  return { ...fb, error: resp?.error || fb.error || "" };
}

export function typeTrustedText(text) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: MSG.TRUSTED_TEXT, text }, (r) => {
        if (!chrome.runtime.lastError && r?.ok) return resolve(true);
        try { resolve(!!document.execCommand("insertText", false, text)); } catch { resolve(false); }
      });
    } catch {
      try { resolve(!!document.execCommand("insertText", false, text)); } catch { resolve(false); }
    }
  });
}

// --- Señales del compositor (lectura pura; sin clics ni escrituras) ---------------------------
export function agentToggleEls() {
  return [...document.querySelectorAll(`${SELECTORS.agentModeChip}, ${SELECTORS.agentModeSwitch}`)];
}
export function agentModePressed() {
  return agentToggleEls().some((el) => isAgentChipOn({
    pressed: el.getAttribute("aria-pressed"),
    checked: el.getAttribute("aria-checked"),
    selected: el.getAttribute("aria-selected"),
    cls: String(el.className || ""),
  }));
}
export function agentCentricGearPresent() {
  return [...document.querySelectorAll(SELECTORS.agentCentricGearButton)].some((b) => hasLigature(b, "settings_2"));
}
export function agentOnlyAnchorPresent() {
  return [...document.querySelectorAll(SELECTORS.agentOnlyAnchorButton)].some((b) => hasLigature(b, "tune"));
}
export function directCommandChipAttached() {
  return !!document.querySelector(SELECTORS.directCommandChip);
}
export function directCommandChip() {
  return visibleAll(SELECTORS.directCommandChip)[0] || null;
}
export function activeDirectCommandLigature() {
  const chip = directCommandChip();
  if (!chip) return null;
  for (const lig of ["image", "videocam", "motion_blur"]) if (hasLigature(chip, lig)) return lig;
  return null;
}
export function composerSignals() {
  const trigger = document.querySelector(SELECTORS.settingsButton);
  const agentCentric = !!document.querySelector(SELECTORS.agentCentricBox);
  const gear = agentCentricGearPresent();
  const toggles = agentToggleEls();
  const panelVisible = visibleAll(SELECTORS.agentPanel).length > 0;
  return {
    triggerAttached: !!trigger,
    triggerVisible: isVisible(trigger),
    togglePresent: toggles.length > 0,
    togglePressed: toggles.some((el) => isAgentChipOn({
      pressed: el.getAttribute("aria-pressed"),
      checked: el.getAttribute("aria-checked"),
      selected: el.getAttribute("aria-selected"),
      cls: String(el.className || ""),
    })),
    panelVisible,
    agentOnlyAnchor: agentOnlyAnchorPresent(),
    directCommandAnchor: directCommandChipAttached() || (agentCentric && gear),
    agentCentric,
    gear,
    directChip: directCommandChipAttached(),
  };
}
export function composerKindNow() {
  return classifyComposer(composerSignals());
}
export function isDirectSurfaceNow() {
  const s = composerSignals();
  return isDirectSurface({
    directChip: s.directChip,
    agentCentric: s.agentCentric,
    gear: s.gear,
    triggerAttached: s.triggerAttached,
    togglePresent: s.togglePresent,
  });
}

// --- Overlays del panel de ajustes / menús (solo visibles y solo los que nos tocan) ----------
// Un snackbar, tooltip o diálogo genérico de CDK no cuenta: no responde a Escape ni tapa la caja.
export function overlayPanes(doc = document) {
  return visibleAll(SELECTORS.overlayPane, doc);
}
export function blockingOverlays(doc = document) {
  const panes = visibleAll(SELECTORS.overlayPane, doc);
  const scope = `${SELECTORS.settingsPaneElement}, ${SELECTORS.settingsRadioGroup}, [role='menuitem'], ${SELECTORS.aspectMenuItemRadio}, ${SELECTORS.overlayToggleButtons}`;
  return panes.filter((p) => p.matches?.(SELECTORS.settingsPaneElement) || !!p.querySelector(scope));
}

// Hasta `escapes` Escape de confianza (re-consultando tras cada uno). `isOpen` permite al
// cierre estricto incluir el panel clásico (sin radios ni menús) y no gastar Escape de más.
export async function closeBlockingOverlays({
  escapes = 2, pauseMs = 300, isOpen = () => blockingOverlays().length > 0,
  pressKey = (k) => pressTrustedKey(k), sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
} = {}) {
  for (let i = 0; i < escapes && isOpen(); i++) {
    await pressKey("Escape");
    await sleep(pauseMs);
  }
  const remaining = blockingOverlays().length;
  return { closed: remaining === 0 && !isOpen(), remaining };
}

// Panel de ajustes vivo: migrado (flow-prompt-box-settings / radios) o clásico (toggles).
// Re-consultar en cada paso: Angular puede recrear el pane tras cambiar de modelo.
export function findSettingsSurface() {
  const panes = overlayPanes();
  let migratedRoot = null, migratedPane = null;
  for (const pane of panes) {
    const root = pane.matches?.(SELECTORS.settingsPaneElement) ? pane : pane.querySelector(SELECTORS.settingsPaneElement);
    if (root && isVisible(root)) { migratedRoot = root; migratedPane = pane; break; }
  }
  if (!migratedRoot) {
    for (const pane of panes) {
      if (visibleAll(SELECTORS.settingsRadio, pane).length > 0) {
        migratedRoot = pane; migratedPane = pane; break;
      }
    }
  }
  if (migratedRoot) return { kind: "migrated", root: migratedRoot, pane: migratedPane };
  const legacy = visibleAll(SELECTORS.overlayToggleButtons);
  if (legacy.length) {
    const pane = legacy[0].closest(SELECTORS.overlayPane) || legacy[0].closest(".cdk-overlay-container") || document.body;
    return { kind: "legacy", root: pane, pane };
  }
  return null;
}

// --- Popover «+» / selector de activos (vivo, sin overlays detached ni ocultos) ---------------
function isSettingsPane(pane) {
  return !!(pane?.matches?.(SELECTORS.settingsPaneElement) || pane?.querySelector?.(SELECTORS.settingsPaneElement) ||
    pane?.querySelector?.(SELECTORS.settingsRadioGroup));
}
export function findLivePicker() {
  // 1) Popover «+» del compositor agent-centric (flow-add-menu-popover-content).
  const pops = visibleAll(SELECTORS.addMenuPopover);
  if (pops.length) {
    const el = pops[pops.length - 1];
    const pane = el.closest(SELECTORS.overlayPane);
    if (pane && !isVisible(pane)) return null;
    return { el, pane: pane || el };
  }
  // 2) Selector clásico de activos (@ / fotogramas): último overlay visible con activos o
  //    buscador que NO sea el panel de ajustes. Los panes ocultos/detached quedan fuera.
  const panes = overlayPanes().filter((p) => {
    if (isSettingsPane(p)) return false;
    if (visibleAll(SELECTORS.assetItem, p).length > 0) return true;
    return visibleAll(SELECTORS.assetSearchInput, p).some((el) => el.matches?.("input") && !el.disabled);
  });
  if (!panes.length) return null;
  const pane = panes[panes.length - 1];
  const el = visibleAll(SELECTORS.addMenuPopover, pane)[0] || pane;
  return { el, pane };
}

export function visibleAssetItems() {
  const live = findLivePicker();
  if (!live) return [];
  // El popover vive dentro de un .cdk-overlay-pane: los activos pueden ser hermanos del
  // contenido flow-add-menu-popover-content, así que se busca en todo el pane vivo.
  const root = live.pane || live.el;
  return visibleAll(SELECTORS.assetItem, root)
    .filter((el) => el.matches?.("button[role='option'], [role='option']") || el.classList?.contains("asset-item"))
    .filter((el) => {
      const pane = el.closest(SELECTORS.overlayPane);
      return !pane || isVisible(pane);
    });
}
export function assetDisplayName(el) {
  const title = el?.querySelector?.(SELECTORS.assetTitle || ".asset-title");
  const t = String(title?.textContent ?? "").trim();
  return t || assetNameFromItemText(el?.innerText || el?.textContent || "");
}
export function visibleAssetSearch() {
  const live = findLivePicker();
  if (!live) return null;
  const root = live.pane || live.el;
  return visibleAll(SELECTORS.assetSearchInput, root).find((el) => el.matches?.("input") && !el.disabled) || null;
}

// Aviso de derechos del popover/overlay (texto visible; ver flow-refs).
export function overlayContainerText() {
  const panes = overlayPanes();
  return panes.map((p) => p.innerText || "").join("\n");
}
