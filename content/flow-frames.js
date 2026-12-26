// Foto→Vídeo (función 004). Verificado en vivo 2026-10-07 (docs/superpowers/notes/2026-10-07-foto-video-fase0.md):
//  - La imagen se sube como un activo más (soltarla sobre .ProseMirror: ensureAssets de flow-refs).
//  - En Vídeo → Fotogramas, pulsar la ranura «Iniciar» abre «Seleccionar una imagen de marco» con buscador;
//    pulsar el activo lo pone como primer fotograma. El uuid de su miniatura = el del chip de la ranura.
// 0.8.26 (Flow 2026-12-15 agent-centric, comando directo /animate):
//  - Las ranuras ya no viven en flow-ingredient-bar .frame-trigger: son button.empty-chip (vacías)
//    o button.chip-container (enlazadas) dentro de flow-prompt-box, en orden DOM (Iniciar, Finalizar).
//    Se usan las primeras si existen; si no, las segundas.
//  - El selector se localiza SIEMPRE dentro del overlay visible; se cierra con Escape de confianza
//    (nunca pulsando chips enlazados ni botones de cierre desconocidos) y se reintenta la búsqueda.
//  - «Borrar instrucción» (botón visible) o selección + delete limpian la caja; al generar Flow vacía ambos.
import { ensureAssets, forgetAssets, failIfRightsNotice, clearPromptBox } from "./flow-refs.js";
import { mediaIdFromUrl } from "../shared/flow-options.js";
import { frameCheck, forgetAssetAfter, frameEvidence } from "../shared/frames.js";
import { REF_MISSING, REF_UPLOAD_FAILED, FRAME_MISSING, FRAME_UPLOAD_FAILED, FRAME_NOT_SET } from "../shared/queue-model.js";
import {
  isVisible, visibleAll, pressTrustedKey, trustedClickElement, findLivePicker, visibleAssetItems,
  visibleAssetSearch, assetDisplayName,
} from "./flow-dom.js";

// Tiempos del selector de fotogramas (referencia Flow 2026-12-15).
const FRAME_PICKER_OPEN_MS = 8000;
const FRAME_SEARCH_ATTEMPTS = 3;
const FRAME_SEARCH_RETRY_PAUSE_MS = 2000;
const FRAME_PICK_MS = 1800;
const FRAME_ADD_TO_PROMPT_MS = 1800;

// --- Ranuras -------------------------------------------------------------------------------
// Ranuras: 0 = «Iniciar», 1 = «Finalizar» (Historia: cambio de lugar/hora, visto en vivo 2026-10-28
// con Omni 1.1 Flash: el vídeo va de una imagen a la otra sin corte).
function slotsOf(deps) {
  const legacy = visibleAll(deps.SELECTORS.frameSlot);
  if (legacy.length) return legacy;
  return visibleAll(deps.SELECTORS.frameSlotFallback);
}
const slotAt = (deps, k) => slotsOf(deps)[k] || null;

function slotImage(slot, deps) {
  if (!slot) return null;
  if (slot.matches?.("img")) return slot;
  return slot.querySelector?.(deps.SELECTORS.frameChipImage) || slot.querySelector?.("img") || null;
}

function frameIdAt(deps, k) {
  const img = slotImage(slotAt(deps, k), deps);
  return img ? mediaIdFromUrl(img.currentSrc || img.getAttribute?.("src") || img.src || "") : null;
}

// Una ranura está vacía si ella misma es button.empty-chip o lo contiene (legacy .frame-trigger).
function isSlotEmpty(slot) {
  if (!slot) return false;
  if (slot.matches?.("button.empty-chip")) return true;
  return !!slot.querySelector?.("button.empty-chip");
}

// Vacías las dos (la de «Finalizar» puede no existir: cuenta como vacía). Sin ranuras visibles
// no se da por vacío nada: en modo Fotogramas las ranuras deben estar montadas.
function slotEmpty(deps) {
  const slots = slotsOf(deps);
  return slots.length > 0 && slots.every(isSlotEmpty);
}

// Control que abre el selector de la ranura. Nunca se pulsa un chip ya enlazado.
function slotOpenControl(slot) {
  if (!slot || !isVisible(slot)) return null;
  if (slot.matches?.("button.empty-chip")) return slot;
  const inner = slot.querySelector?.("button.empty-chip");
  if (inner && isVisible(inner)) return inner;
  if (slot.matches?.("button.chip-container") || slot.querySelector?.("img")) return null; // enlazada
  const btn = slot.matches?.("button") ? slot : slot.querySelector?.("button");
  return btn && isVisible(btn) ? btn : null;
}

function promptTextNow(pm) {
  return String(pm?.innerText || pm?.textContent || "").replace(/\u200b/g, "").trim();
}

// --- Selector de activos (vivo, sin overlays detached) --------------------------------------
function pickerOpen(sel) {
  if (findLivePicker()) return true;
  if (visibleAll(sel.assetItem).length > 0) return true;
  return visibleAll(sel.assetSearchInput).some((el) => el.matches?.("input") && !el.disabled);
}

async function dismissPicker(deps) {
  const { sleep, waitFor, SELECTORS } = deps;
  if (!pickerOpen(SELECTORS)) return;
  for (let i = 0; i < 2 && pickerOpen(SELECTORS); i++) {
    try { await pressTrustedKey("Escape"); } catch {}
    await sleep(240);
  }
  if (pickerOpen(SELECTORS)) {
    const backdrop = visibleAll(SELECTORS.overlayBackdrop).pop() || null;
    if (backdrop) {
      try { backdrop.click(); } catch {}
      await sleep(280);
    }
  }
  await waitFor(() => (!pickerOpen(SELECTORS) ? true : null), 1600, 120).catch(() => null);
}

async function waitPickerReady(deps, ms) {
  if (!(ms > 0)) return null;
  try {
    return await deps.waitFor(() => {
      const live = findLivePicker();
      if (!live) return null;
      const search = visibleAssetSearch();
      const items = visibleAssetItems();
      return search || items.length ? { live, search, items } : null;
    }, ms, 150);
  } catch {
    return null;
  }
}

async function openFramePicker(deps, k, openMs) {
  const ctl = slotOpenControl(slotAt(deps, k));
  if (!ctl) return null;
  try { ctl.click(); } catch {}
  let ready = await waitPickerReady(deps, Math.min(1500, openMs));
  if (ready) return ready;
  // Respaldo: clic real (CDP) solo si el clic sintético no abrió nada todavía.
  if (!pickerOpen(deps.SELECTORS)) {
    const cur = slotOpenControl(slotAt(deps, k));
    if (cur && isVisible(cur)) {
      await trustedClickElement(cur).catch(() => null);
      ready = await waitPickerReady(deps, Math.max(0, openMs - 1500));
      if (ready) return ready;
    }
  }
  return null;
}

function setSearchInput(search, text) {
  if (!search) return;
  try { search.focus(); } catch {}
  try {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    if (setter) setter.call(search, text); else search.value = text;
  } catch {
    try { search.value = text; } catch {}
  }
  search.dispatchEvent(new Event("input", { bubbles: true }));
  search.dispatchEvent(new Event("change", { bubbles: true }));
}

// 0.6.2 (frame-equivocado): lo que vio el selector en la última elección de cada ranura (para la telemetría).
const lastPick = [];
const itemIdOf = (el) => {
  const img = el?.querySelector?.("img");
  return img ? mediaIdFromUrl(img.currentSrc || img.getAttribute?.("src") || img.src || "") : null;
};

// Pone el activo `name` en la ranura k (0 «Iniciar», 1 «Finalizar»). Devuelve el uuid de su miniatura
// en el selector (o null si no se pudo). Reabre el selector hasta 3 veces con 2 s de pausa.
async function pickFrame(name, deps, k = 0) {
  const { waitFor, sleep, SELECTORS } = deps;
  for (let attempt = 0; attempt < FRAME_SEARCH_ATTEMPTS; attempt++) {
    const slot = slotAt(deps, k);
    if (!slotOpenControl(slot)) {
      lastPick[k] = { ranura: k, etapa: "sin-casilla", intento: attempt + 1 };
      return null;
    }
    const ready = await openFramePicker(deps, k, FRAME_PICKER_OPEN_MS);
    if (!ready) {
      lastPick[k] = { ranura: k, etapa: "sin-picker", intento: attempt + 1 };
      await dismissPicker(deps);
      if (attempt < FRAME_SEARCH_ATTEMPTS - 1) await sleep(FRAME_SEARCH_RETRY_PAUSE_MS);
      continue;
    }
    const { search } = ready;
    if (search) setSearchInput(search, name);
    const item = await waitFor(
      () => visibleAssetItems().find((el) => assetDisplayName(el) === name) || null,
      search ? 4000 : 2500, 200,
    ).catch(() => null);
    if (!item) {
      lastPick[k] = {
        ranura: k, etapa: "sin-imagen", buscados: visibleAssetItems().length, intento: attempt + 1,
        conBuscador: !!search,
      };
      await dismissPicker(deps);
      if (attempt < FRAME_SEARCH_ATTEMPTS - 1) await sleep(FRAME_SEARCH_RETRY_PAUSE_MS);
      continue;
    }
    await sleep(300); // que termine de redibujar la lista
    const all = visibleAssetItems();
    const same = all.filter((el) => assetDisplayName(el) === name);
    const id = itemIdOf(item);
    const pick = {
      ranura: k, etapa: "elegida", intento: attempt + 1, buscados: all.length, coincidencias: same.length,
      idsDistintos: new Set(same.map(itemIdOf)).size,
      clase: String(item.className || ""),
      marcadoAntes: /selected|checked|active/i.test(String(item.className || "")) || item.getAttribute("aria-selected") === "true",
      agregar: false, sameIds: same.map(itemIdOf), allIds: all.map(itemIdOf),
    };
    lastPick[k] = pick;
    try { item.click(); } catch {}
    let bound = await waitFor(() => frameIdAt(deps, k) || null, FRAME_PICK_MS, 150).catch(() => null);
    if (!bound) {
      // Si el activo no estaba marcado, el clic solo lo marca (vista previa): confirmar con el botón
      // visible «Agregar a la instrucción» (nunca a ciegas).
      let confirm = visibleAll(SELECTORS.assetAddToPrompt)[0] || null;
      if (!confirm && isVisible(item)) {
        await trustedClickElement(item).catch(() => null);
        bound = await waitFor(() => frameIdAt(deps, k) || null, 900, 150).catch(() => null);
        if (!bound) confirm = visibleAll(SELECTORS.assetAddToPrompt)[0] || null;
      }
      if (!bound && confirm) {
        try { confirm.click(); } catch {}
        pick.agregar = true;
        bound = await waitFor(() => frameIdAt(deps, k) || null, FRAME_ADD_TO_PROMPT_MS, 150).catch(() => null);
        if (!bound && confirm.isConnected && isVisible(confirm)) {
          await trustedClickElement(confirm).catch(() => null);
          bound = await waitFor(() => frameIdAt(deps, k) || null, 3000, 150).catch(() => null);
        }
      }
    }
    if (!bound) {
      pick.etapa = "sin-ranura";
      lastPick[k] = pick;
      await dismissPicker(deps);
      if (attempt < FRAME_SEARCH_ATTEMPTS - 1) { await sleep(FRAME_SEARCH_RETRY_PAUSE_MS); continue; }
      return null;
    }
    await dismissPicker(deps);
    return id;
  }
  await dismissPicker(deps);
  return null;
}

// ¿Está ya el activo en el proyecto? Se mira en el selector de la ranura «Iniciar» (verificado en vivo
// en modo Fotogramas; el menú «+» de las referencias puede no estar en este modo). Un solo intento corto.
async function frameAssetExists(name, deps) {
  const { waitFor, sleep } = deps;
  failIfRightsNotice(deps);
  if (!slotOpenControl(slotAt(deps, 0))) return false;
  const ready = await openFramePicker(deps, 0, 5000);
  let found = false;
  if (ready) {
    if (ready.search) setSearchInput(ready.search, name);
    await waitFor(() => {
      const items = visibleAssetItems();
      return items.some((el) => assetDisplayName(el) === name) ? true : null;
    }, 2400, 200).catch(() => null);
    found = visibleAssetItems().some((el) => assetDisplayName(el) === name);
  }
  failIfRightsNotice(deps); // si salió mientras tanto, no cerrarlo (sería «Cancelar»)
  await dismissPicker(deps);
  await sleep(250);
  return found;
}

// Deja la caja limpia: sin prompt y con las ranuras vacías. Primero el botón visible «Borrar
// instrucción»; si no está o no basta, selección + delete sobre el editor. Nunca pulsa chips enlazados.
async function clearComposer(deps) {
  const { SELECTORS, sleep, waitFor } = deps;
  await dismissPicker(deps);
  await sleep(120);
  const pm = deps.$(SELECTORS.promptInput);
  const clearBtn = () => visibleAll(SELECTORS.clearPromptButton)
    .find((b) => b.matches?.("button") && !b.disabled) || null;
  const hasText = () => !!pm && promptTextNow(pm) !== "";
  if (hasText() || !slotEmpty(deps)) {
    const btn = clearBtn();
    if (btn) {
      try { btn.click(); } catch {}
      await sleep(250);
    }
  }
  if (hasText()) {
    await clearPromptBox(pm, deps); // botón visible si sigue, o selección + delete verificado
  }
  if (!slotEmpty(deps)) {
    // El botón «Borrar instrucción» puede tardar en aparecer tras pegar texto/poner el fotograma.
    const btn = clearBtn();
    if (btn) {
      try { btn.click(); } catch {}
    }
    await waitFor(() => slotEmpty(deps) || null, 2500, 150).catch(() => null);
  }
  await sleep(150);
}

const refOf = (f) => ({ tag: f.name, imageKey: f.imageKey, hash: f.hash, name: f.name, source: f.source || "frames" });

// Sube (si falta), pone el fotograma (y, si hay `endFrame`, la imagen final en «Finalizar»), escribe
// el prompt y VERIFICA todo. Un reintento; si no cuadra, lanza el código y NO se pulsa Generar.
// Devuelve los uuid de las miniaturas puestas (no son el resultado).
export async function prepareFrame(pm, prompt, frame, deps, endFrame = null) {
  const ref = refOf(frame);
  const refs = endFrame ? [ref, refOf(endFrame)] : [ref];
  lastPick.length = 0;
  try {
    await clearComposer(deps); // ranura vacía: su selector es el que dice si el activo ya está
    await ensureAssets(refs, { ...deps, assetExists: frameAssetExists });
  } catch (e) {
    const base = String(e.message).split(":")[0];
    if (base === REF_MISSING) throw deps.failWith(FRAME_MISSING, "sin-imagen");
    if (base === REF_UPLOAD_FAILED) throw deps.failWith(FRAME_UPLOAD_FAILED, "subida");
    throw e; // aviso de derechos u otros: tal cual
  }
  let code = FRAME_NOT_SET;
  for (let attempt = 0; attempt < 2; attempt++) {
    await clearComposer(deps);
    const expectedId = await pickFrame(frame.name, deps, 0);
    if (!expectedId) { code = FRAME_NOT_SET; continue; }
    const endId = endFrame ? await pickFrame(endFrame.name, deps, 1) : null;
    if (endFrame && !endId) { code = FRAME_NOT_SET; continue; }
    await deps.insertPrompt(pm, prompt);
    await deps.sleep(500);
    const check = (exp, k) => frameCheck({
      expectedId: exp, actualId: frameIdAt(deps, k), expectedPrompt: prompt, actualPrompt: pm.innerText, videoMode: deps.isVideoLabel(),
    });
    code = check(expectedId, 0) || (endFrame ? check(endId, 1) : null);
    if (!code) return endId ? [expectedId, endId] : [expectedId];
  }
  const marco = code === "frame-equivocado" || code === FRAME_NOT_SET ? pickEvidence(deps) : null;
  await clearComposer(deps);
  // Flow pudo perder el activo (borrado del proyecto): el próximo intento lo comprobará y lo resubirá.
  if (forgetAssetAfter(code)) await forgetAssets(refs).catch(() => {});
  const err = deps.failWith(code, "verificacion");
  if (marco && err.diag) err.diag.marco = marco;
  throw err;
}

// Qué imagen puso Flow respecto a lo que había en el selector (ver frameEvidence en shared/frames.js).
function pickEvidence(deps) {
  return frameEvidence(lastPick, [frameIdAt(deps, 0), frameIdAt(deps, 1)]);
}
