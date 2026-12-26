// Referencias en Google Flow (función 001). Verificado en vivo 2026-10-05:
//  - SUBIR: soltar un File sobre .ProseMirror lo sube al proyecto (aparece en la lista de
//    activos con su nombre de archivo) pero NO lo adjunta.
//  - ADJUNTAR: escribir "@" abre el selector de activos; pulsar un .asset-item inserta
//    <span class="mention-chip" data-mention-id="<id>"> en el texto y lo adjunta.
// 0.8.26 (Flow 2026-12-15 agent-centric):
//  - SUBIR en el compositor agent-centric: el «+» de la caja (o el chip vacío de /animate) abre
//    flow-add-menu-popover-content, que trae un input[type=file] oculto y button.sidebar-upload-btn.
//    Se rellena el input oculto directamente (sin abrir el diálogo nativo) y se cierra con Escape
//    de confianza. Nunca se pulsa el «+» del nav-rail lateral.
//  - Respaldo universal: soltar el File sobre .ProseMirror.
//  - El selector vivo se busca SIEMPRE dentro del .cdk-overlay-pane visible (nunca detached/oculto).
// Cada imagen se sube UNA vez por proyecto (registro en chrome.storage.local "faFlowAssets").
import { MSG } from "../shared/messages.js";
import { splitPromptSegments } from "../shared/references.js";
import {
  projectIdFromUrl, assetNameFromItemText, mentionsMatch, mentionFilterText, pickerFiltered,
  pickerSearchStep, mentionFailStep, isRightsNotice, segmentWriteModes,
} from "../shared/flow-options.js";
import { REF_UPLOAD_FAILED, REF_MENTION_FAILED, RIGHTS_NOTICE, refImageErrorCode } from "../shared/queue-model.js";
import {
  isVisible, visibleAll, hasLigature, pressTrustedKey, trustedClickElement, findLivePicker,
  visibleAssetItems, visibleAssetSearch, assetDisplayName, overlayContainerText, isDirectSurfaceNow,
} from "./flow-dom.js";

const ASSETS_KEY = "faFlowAssets";
const UPLOAD_APPEAR_MS = 60000; // FRAME_UPLOAD_S: un archivo grande en un enlace lento puede tardar

// Aviso «Derechos para usar esta imagen» de Flow abierto. Hay que mirarlo ANTES de cerrar ventanas:
// Escape / clic fuera equivalen a «Cancelar» y anularían la subida sin que el usuario lo vea.
const rightsNoticeOpen = () => {
  const visibleText = overlayContainerText();
  const containerText = document.querySelector(".cdk-overlay-container")?.innerText || "";
  return isRightsNotice(`${visibleText}\n${containerText}`);
};
export function failIfRightsNotice(deps) {
  if (rightsNoticeOpen()) throw deps.failWith(RIGHTS_NOTICE, "aviso-derechos");
}

// --- Cierre del selector/popover vivo (Escape de confianza) -----------------------------------
async function dismissPicker(deps) {
  const { sleep, waitFor, SELECTORS: sel } = deps;
  const open = () => !!findLivePicker() ||
    visibleAll(sel.assetItem).length > 0 ||
    visibleAll(sel.assetSearchInput).some((el) => el.matches?.("input"));
  if (!open()) return;
  for (let i = 0; i < 2 && open(); i++) {
    try { await pressTrustedKey("Escape"); } catch {}
    await sleep(220);
  }
  if (open()) {
    const backdrop = visibleAll(sel.overlayBackdrop).pop() || null;
    if (backdrop) {
      try { backdrop.click(); } catch {}
      await sleep(260);
    }
  }
  if (open()) {
    const closeBtn = visibleAll("flow-add-menu-popover-content button").find((b) => hasLigature(b, "close"));
    if (closeBtn && isVisible(closeBtn)) {
      try { closeBtn.click(); } catch {}
      await sleep(220);
    }
  }
  await waitFor(() => !open() || null, 1500, 120).catch(() => null);
}

// --- Limpieza de la caja de prompt (botón «Borrar instrucción» o selección + delete) -----------
function promptTextNow(pm) {
  return String(pm?.innerText || pm?.textContent || "").replace(/\u200b/g, "").trim();
}

export function deletePromptContents(pm) {
  if (!pm) return false;
  try {
    pm.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(pm);
    sel.removeAllRanges();
    sel.addRange(range);
    return !!document.execCommand("delete");
  } catch {
    return false;
  }
}

// Deja la caja vacía y lo verifica. Devuelve true si quedó vacía.
export async function clearPromptBox(pm, deps) {
  const { sleep, waitFor, SELECTORS: sel } = deps;
  const box = pm || deps.$(sel.promptInput);
  if (!box) return true;
  const empty = () => promptTextNow(box) === "";
  if (empty()) return true;
  const btn = visibleAll(sel.clearPromptButton).find((b) => b.matches?.("button") && !b.disabled) || null;
  if (btn) {
    try { btn.click(); } catch {}
    await sleep(250);
    if (await waitFor(() => empty() || null, 1500, 120).catch(() => null)) return true;
  }
  deletePromptContents(box);
  await sleep(160);
  if (!empty()) {
    deletePromptContents(box);
    try {
      box.dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", code: "Delete", keyCode: 46, which: 46, bubbles: true, cancelable: true }));
      box.dispatchEvent(new KeyboardEvent("keyup", { key: "Delete", code: "Delete", keyCode: 46, which: 46, bubbles: true, cancelable: true }));
    } catch {}
    await sleep(180);
  }
  try {
    await waitFor(() => empty() || null, 1200, 120);
  } catch {}
  return empty();
}

// --- Apertura del popover «+» (solo dentro de flow-prompt-box; nunca el nav-rail) --------------
function visiblePromptBoxAdd(deps) {
  return visibleAll(deps.SELECTORS.promptBoxAddButton)
    .filter((b) => !b.closest?.("flow-agent-centric-nav-rail") && !b.closest?.("flow-agent-panel"))
    .find((b) => hasLigature(b, "add") && !b.matches?.("button.agent-settings-button")) || null;
}

function visibleEmptyFrameChip(deps) {
  return visibleAll(deps.SELECTORS.frameSlotFallback)
    .find((el) => el.matches?.("button.empty-chip") && isVisible(el)) || null;
}

async function waitAddPopover(deps, timeoutMs) {
  try {
    return await deps.waitFor(() => findLivePicker() || null, timeoutMs, 150);
  } catch {
    return null;
  }
}

async function openAddPopover(deps) {
  const already = findLivePicker();
  if (already) return already;
  const opener = visiblePromptBoxAdd(deps) || visibleEmptyFrameChip(deps);
  if (!opener) return null;
  try { opener.click(); } catch {}
  let live = await waitAddPopover(deps, 2500);
  if (live) return live;
  // Respaldo: clic real (CDP) si el sintético no abrió el popover.
  const cur = visiblePromptBoxAdd(deps) || visibleEmptyFrameChip(deps);
  if (cur && isVisible(cur)) {
    await trustedClickElement(cur).catch(() => null);
    live = await waitAddPopover(deps, 6000);
    if (live) return live;
  }
  await dismissPicker(deps);
  return null;
}

function findPopoverFileInput(live) {
  const root = live?.pane || live?.el;
  if (!root?.querySelector) return null;
  // El input[type=file] está oculto a propósito: se localiza SIN filtro de visibilidad.
  return root.querySelector("flow-add-menu-popover-content input[type='file']") ||
    root.querySelector("input[type='file']") ||
    live?.el?.querySelector?.("input[type='file']") || null;
}

function setInputFiles(input, file) {
  const dt = new DataTransfer();
  dt.items.add(file);
  let ok = false;
  try {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "files")?.set;
    if (setter) setter.call(input, dt.files); else input.files = dt.files;
    ok = (input.files?.length || 0) > 0;
  } catch {}
  if (!ok) {
    try { input.files = dt.files; ok = (input.files?.length || 0) > 0; } catch {}
  }
  if (!ok) return false;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  input.dispatchEvent(new Event("change", { bubbles: true }));
  return true;
}

// --- Subida de la imagen ---------------------------------------------------------------
function requestImage(imageKey, source) {
  return new Promise((resolve) =>
    chrome.runtime.sendMessage({ type: MSG.GET_REF_IMAGE, imageKey, source }, (r) =>
      resolve(chrome.runtime.lastError ? { ok: false } : r)));
}

async function refFile(ref, deps) {
  const r = await requestImage(ref.imageKey, ref.source);
  if (!r?.ok) throw deps.failWith(refImageErrorCode(r?.error, ref.tag), "sin-imagen");
  const blob = await (await fetch(r.dataUrl)).blob();
  return new File([blob], ref.name, { type: blob.type || "image/webp" });
}

// Escribe donde esté el foco con un teclado "real" (CDP vía background). execCommand devuelve
// false si la página no tiene el foco (el usuario acaba de pulsar Iniciar en el panel).
function typeText(text) {
  return new Promise((resolve) =>
    chrome.runtime.sendMessage({ type: MSG.TRUSTED_TEXT, text }, (r) => {
      if (!chrome.runtime.lastError && r?.ok) return resolve(true);
      resolve(document.execCommand("insertText", false, text));
    }));
}

async function uploadByDrop(ref, deps) {
  const file = await refFile(ref, deps);
  const pm = deps.$(deps.SELECTORS.promptInput);
  if (!pm) throw deps.failWith(`${REF_UPLOAD_FAILED}:${ref.tag}`, "sin-prompt");
  const dt = new DataTransfer();
  dt.items.add(file);
  for (const type of ["dragenter", "dragover", "drop"]) {
    pm.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  }
}

// Intenta la subida por el popover del compositor agent-centric. Devuelve true si inyectó el
// archivo en el input oculto y cerró el popover; false si no aplica (se usa el drop clásico).
async function uploadByPopover(ref, deps) {
  let live = findLivePicker();
  if (!live) {
    // En el compositor clásico no existe este popover: no pulsar «+» a ciegas.
    if (!isDirectSurfaceNow() && !visibleEmptyFrameChip(deps)) return false;
    live = await openAddPopover(deps);
    if (!live) return false;
  }
  const input = findPopoverFileInput(live);
  if (!input) {
    await dismissPicker(deps);
    return false;
  }
  const file = await refFile(ref, deps);
  if (!setInputFiles(input, file)) {
    await dismissPicker(deps);
    return false;
  }
  await deps.sleep(600); // que Flow reciba el archivo antes de cerrar el popover
  await dismissPicker(deps);
  await deps.sleep(200);
  return true;
}

// Sube las referencias que falten en este proyecto. Lanza REF_UPLOAD_FAILED si alguna no aparece.
// Si ya consta como subida en este proyecto, no se abre el menú para comprobarlo (si Flow la
// hubiera perdido, la mención falla y forgetAssets() obliga a comprobar/subir en el reintento).
export async function ensureAssets(refs, deps) {
  // Foto→Vídeo (004) comprueba los activos con el selector de la ranura «Iniciar» (deps.assetExists).
  const assetExists = deps.assetExists || defaultAssetExists;
  const projectId = projectIdFromUrl(location.href) || "sin-proyecto";
  const store = (await chrome.storage.local.get(ASSETS_KEY))[ASSETS_KEY] || {};
  const known = store[projectId] || {};
  for (const ref of refs) {
    if (known[ref.hash]?.name === ref.name) continue;
    if (await assetExists(ref.name, deps)) {
      known[ref.hash] = { name: ref.name, uploadedAt: Date.now() };
      continue;
    }
    // 0.8.26: primero el popover agent-centric (input oculto); si no aplica, drop en ProseMirror.
    if (!(await uploadByPopover(ref, deps))) await uploadByDrop(ref, deps);
    // Flow tarda unos segundos en procesar la subida: primera comprobación a los 4 s y luego
    // cada 3 s, hasta 60 s. Si sale el aviso de derechos, se pausa el lote para que lo decida el usuario.
    await deps.waitFor(rightsNoticeOpen, 4000, 250).catch(() => {});
    failIfRightsNotice(deps);
    let appeared = await assetExists(ref.name, deps);
    const deadline = Date.now() + UPLOAD_APPEAR_MS;
    while (!appeared && Date.now() < deadline) {
      await deps.sleep(3000);
      failIfRightsNotice(deps);
      appeared = await assetExists(ref.name, deps);
    }
    if (!appeared) throw deps.failWith(`${REF_UPLOAD_FAILED}:${ref.tag}`, "no-aparece");
    known[ref.hash] = { name: ref.name, uploadedAt: Date.now() };
  }
  await chrome.storage.local.set({ [ASSETS_KEY]: { ...store, [projectId]: known } });
}

// Olvida que estas imágenes están subidas en el proyecto (tras una mención fallida).
export async function forgetAssets(refs) {
  const projectId = projectIdFromUrl(location.href) || "sin-proyecto";
  const store = (await chrome.storage.local.get(ASSETS_KEY))[ASSETS_KEY] || {};
  const known = { ...(store[projectId] || {}) };
  for (const ref of refs) delete known[ref.hash];
  await chrome.storage.local.set({ [ASSETS_KEY]: { ...store, [projectId]: known } });
}

// --- Selector de activos vivo ------------------------------------------------------------
async function waitPickerReady(deps, timeoutMs) {
  try {
    return await deps.waitFor(() => {
      const live = findLivePicker();
      if (!live) return null;
      const search = visibleAssetSearch();
      const items = visibleAssetItems();
      return search || items.length ? { live, search, items } : null;
    }, timeoutMs, 150);
  } catch {
    return null;
  }
}

// Abre el selector de activos (menú «+» clásico o popover agent-centric) y espera a que la
// lista/buscador estén listos. Si no aplica o no se abre, devuelve null sin dejar overlays abiertos.
async function openPickerForList(deps) {
  const ready0 = await waitPickerReady(deps, 120);
  if (ready0) return ready0;
  const add = visibleAll(deps.SELECTORS.addIngredientsButton)[0] || null;
  const agentOpener = isDirectSurfaceNow() ? (visiblePromptBoxAdd(deps) || visibleEmptyFrameChip(deps)) : null;
  const opener = add || agentOpener;
  if (!opener) return null;
  try { opener.click(); } catch {}
  let ready = await waitPickerReady(deps, 2000);
  if (ready) return ready;
  // Si el clic sintético abrió algún overlay sin lista, no re-clickear a ciegas: cerrar y salir.
  if (findLivePicker()) {
    await dismissPicker(deps);
    return null;
  }
  const cur = (add && isVisible(add) ? add : null) ||
    (isDirectSurfaceNow() ? (visiblePromptBoxAdd(deps) || visibleEmptyFrameChip(deps)) : null);
  if (cur && isVisible(cur)) {
    await trustedClickElement(cur).catch(() => null);
    ready = await waitPickerReady(deps, 6000);
    if (ready) return ready;
  }
  await dismissPicker(deps);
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

async function searchPickerForItem(name, deps, { waitMs = 2500 } = {}) {
  const search = visibleAssetSearch();
  if (!search) return { found: false, item: null, searched: false };
  setSearchInput(search, name);
  const item = await deps.waitFor(
    () => visibleAssetItems().find((el) => assetDisplayName(el) === name) || null,
    waitMs, 200,
  ).catch(() => null);
  return { found: !!item, item, searched: true };
}

// ¿Existe en el proyecto un activo con este nombre exacto? (selector de activos visible)
async function defaultAssetExists(name, deps) {
  failIfRightsNotice(deps);
  const ready = await openPickerForList(deps);
  let found = false;
  if (ready) {
    await searchPickerForItem(name, deps, { waitMs: 2400 });
    found = visibleAssetItems().some((el) => assetDisplayName(el) === name);
  }
  failIfRightsNotice(deps); // si salió mientras tanto, no cerrarlo (sería «Cancelar»)
  await dismissPicker(deps);
  await deps.sleep(250);
  return found;
}

function pasteText(pm, text) {
  if (!text) return;
  const dt = new DataTransfer();
  dt.setData("text/plain", text);
  pm.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}

function placeCaretAtEnd(pm) {
  pm.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(pm);
  range.collapse(false);
  sel.removeAllRanges();
  sel.addRange(range);
}

// "@" abre el selector de Flow; lo que se escribe DESPUÉS va a su buscador y filtra la lista
// (escribir "@nombre" de golpe no filtra: el texto se quedaba en el prompt). Se pulsa el activo
// con el nombre exacto y se comprueba que la mención quedó en la caja.
// Verificado en vivo: el selector tarda ~1-1,5 s en abrir y solo entonces su buscador toma el
// foco; si queda abierta una lista anterior, hay que cerrarla antes o el filtro cae en el prompt.
// Estado técnico (sin el texto del prompt) para la telemetría cuando falla una mención.
let lastMentionDiag = null;
function mentionDiag(pm, deps, extra) {
  const a = document.activeElement;
  const text = pm.innerText || "";
  return {
    ...extra,
    largo: text.length,
    terminaEnArroba: /@\s*$/.test(text),
    chips: deps.$$(deps.SELECTORS.mentionChip).length,
    items: visibleAssetItems().length,
    overlays: visibleAll(deps.SELECTORS.overlayPane).length,
    activo: a ? `${a.tagName}.${String(a.className || "").slice(0, 40)}` : "",
    foco: document.hasFocus(),
    oculto: document.hidden,
  };
}

async function insertMention(pm, ref, deps) {
  const { $$, waitFor, sleep, SELECTORS: sel } = deps;
  const names = () => visibleAssetItems().map(assetDisplayName);
  const findItem = () => visibleAssetItems().find((el) => assetDisplayName(el) === ref.name) || null;
  const chipsNamed = () => $$(sel.mentionChip).filter((s) => (s.innerText || "").trim() === ref.name).length;
  // Antes Flow enfocaba el buscador al abrir la lista; desde 2026-11-04 no: se enfoca aquí.
  const searchFocused = () => {
    const search = visibleAssetSearch();
    const items = visibleAssetItems().length;
    const step = pickerSearchStep({
      items,
      hasSearch: !!search,
      focused: !!search && document.activeElement === search,
    });
    if (step === "enfocar" && search) {
      try { search.focus(); } catch {}
      return false; // se confirma en la siguiente vuelta con document.activeElement === search
    }
    return step === "listo";
  };
  const filter = mentionFilterText(ref.name);
  await dismissPicker(deps);
  const before = chipsNamed();
  placeCaretAtEnd(pm);
  const before0 = mentionDiag(pm, deps, { fase: "antes" });
  const inserted = await typeText("@");
  const t0 = Date.now();
  if (!(await waitFor(searchFocused, 8000, 200).catch(() => false))) {
    lastMentionDiag = { antes: before0, despues: mentionDiag(pm, deps, { insertado: inserted, ms: Date.now() - t0 }) };
    return "selector-no-abre";
  }
  await typeText(filter);
  // Flow filtra al recibir el evento "input" del buscador; con la escritura vía CDP a veces no
  // llega (visto en vivo): se asegura el valor y se avisa al buscador.
  const search = visibleAssetSearch();
  if (search) setSearchInput(search, filter);
  if (!(await waitFor(() => pickerFiltered(names(), filter) && findItem(), 5000, 200).catch(() => null))) return "no-filtra";
  await sleep(400); // que Flow termine de redibujar la lista antes de pulsar
  const item = findItem();
  if (!item) return "sin-activo";
  try { item.click(); } catch {}
  let ok = !!(await waitFor(() => chipsNamed() > before, 1600, 150).catch(() => null));
  if (!ok) {
    const cur = findItem();
    if (cur && isVisible(cur)) await trustedClickElement(cur).catch(() => null);
    ok = !!(await waitFor(() => chipsNamed() > before, 2800, 150).catch(() => null));
  }
  await dismissPicker(deps);
  return ok ? true : "sin-chip";
}

export function readMentions(deps) {
  return deps.$$(deps.SELECTORS.mentionChip).map((s) => ({ name: (s.innerText || "").trim(), id: s.getAttribute("data-mention-id") || "" }));
}

// Escribe el prompt con las menciones reales. Un reintento; si no cuadra => REF_MENTION_FAILED.
export async function writePromptWithRefs(pm, prompt, refs, deps) {
  const byTag = new Map(refs.map((r) => [r.tag, r]));
  const segments = splitPromptSegments(prompt, refs.map((r) => r.tag));
  let reason = "";
  lastMentionDiag = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    await dismissPicker(deps);
    await clearPromptBox(pm, deps);
    let ok = true;
    const modes = segmentWriteModes(segments);
    for (const [i, seg] of segments.entries()) {
      if ("text" in seg) {
        placeCaretAtEnd(pm);
        // Tras una mención el texto pegado no llegaba a Flow (solo se ve en la caja): teclado real.
        if (modes[i] === "type") await typeText(seg.text);
        else pasteText(pm, seg.text);
        await deps.sleep(150);
      } else {
        const r = await insertMention(pm, byTag.get(seg.ref), deps);
        if (r !== true) {
          reason = mentionFailStep(refs.findIndex((x) => x.tag === seg.ref), r);
          ok = false;
          break;
        }
      }
    }
    await dismissPicker(deps);
    if (ok && mentionsMatch(refs.map((r) => r.name), readMentions(deps))) return;
    if (ok) reason = mentionFailStep(-1, "menciones-no-cuadran");
  }
  await dismissPicker(deps);
  await clearPromptBox(pm, deps); // no dejar texto a medias en la caja
  // Solo se olvida la subida si el activo no aparecía en la lista; si el fallo fue al escribir
  // la mención, volver a abrir el menú «+» para comprobarlas no ayuda (era el «abre/añade» visto).
  if (/:sin-activo$|:no-filtra$/.test(reason)) await forgetAssets(refs).catch(() => {});
  const err = deps.failWith(`${REF_MENTION_FAILED}:${refs.map((r) => r.tag).join(",")}`, reason);
  if (lastMentionDiag && err.diag) err.diag.mencion = lastMentionDiag;
  throw err;
}

// Re-export para consumidores que solo necesitan el nombre visible de un activo.
export { assetNameFromItemText };
