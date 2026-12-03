// Referencias en Google Flow (función 001). Verificado en vivo 2026-10-05:
//  - SUBIR: soltar un File sobre .ProseMirror lo sube al proyecto (aparece en la lista de
//    activos con su nombre de archivo) pero NO lo adjunta.
//  - ADJUNTAR: escribir "@" abre el selector de activos; pulsar un .asset-item inserta
//    <span class="mention-chip" data-mention-id="<id>"> en el texto y lo adjunta.
// Cada imagen se sube UNA vez por proyecto (registro en chrome.storage.local "faFlowAssets").
import { MSG } from "../shared/messages.js";
import { splitPromptSegments } from "../shared/references.js";
import { projectIdFromUrl, assetNameFromItemText, mentionsMatch, mentionFilterText, pickerFiltered, pickerSearchStep, mentionFailStep, isRightsNotice, segmentWriteModes } from "../shared/flow-options.js";
import { REF_UPLOAD_FAILED, REF_MENTION_FAILED, RIGHTS_NOTICE, refImageErrorCode } from "../shared/queue-model.js";

const ASSETS_KEY = "faFlowAssets";

function closeOverlays(deps) {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  deps.$(".cdk-overlay-backdrop")?.click();
}

// Aviso «Derechos para usar esta imagen» de Flow abierto. Hay que mirarlo ANTES de cerrar ventanas:
// Escape / clic fuera equivalen a «Cancelar» y anularían la subida sin que el usuario lo vea.
const rightsNoticeOpen = () => isRightsNotice(document.querySelector(".cdk-overlay-container")?.innerText);
export function failIfRightsNotice(deps) {
  if (rightsNoticeOpen()) throw deps.failWith(RIGHTS_NOTICE, "aviso-derechos");
}

// ¿Existe en el proyecto un activo con este nombre exacto? (menú «+» + buscador)
async function defaultAssetExists(name, deps) {
  const { $, $$, sleep, SELECTORS } = deps;
  failIfRightsNotice(deps);
  $(SELECTORS.addIngredientsButton)?.click();
  await sleep(1200);
  const search = $(SELECTORS.assetSearchInput);
  if (search) {
    search.focus();
    search.value = name;
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(900);
  }
  const found = $$(SELECTORS.assetItem).some((el) => assetNameFromItemText(el.innerText) === name);
  failIfRightsNotice(deps); // si salió mientras tanto, no cerrarlo (sería «Cancelar»)
  closeOverlays(deps);
  await sleep(300);
  return found;
}

// source "frames" = imagen de Foto→Vídeo (004); si no, de las bibliotecas de referencias.
function requestImage(imageKey, source) {
  return new Promise((resolve) =>
    chrome.runtime.sendMessage({ type: MSG.GET_REF_IMAGE, imageKey, source }, (r) =>
      resolve(chrome.runtime.lastError ? { ok: false } : r)));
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
  const r = await requestImage(ref.imageKey, ref.source);
  if (!r?.ok) throw deps.failWith(refImageErrorCode(r?.error, ref.tag), "sin-imagen");
  const blob = await (await fetch(r.dataUrl)).blob();
  const file = new File([blob], ref.name, { type: blob.type || "image/webp" });
  const pm = deps.$(deps.SELECTORS.promptInput);
  const dt = new DataTransfer();
  dt.items.add(file);
  for (const type of ["dragenter", "dragover", "drop"]) {
    pm.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
  }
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
    await uploadByDrop(ref, deps);
    // Flow tarda unos segundos en procesar la subida: primera comprobación a los 4 s y luego
    // cada 3 s, hasta ~45 s (antes se abría el menú cada 2 s y parecía que no esperaba).
    // Si en ese rato sale el aviso de derechos, se pausa el lote para que lo decida el usuario.
    await deps.waitFor(rightsNoticeOpen, 4000, 250).catch(() => {});
    failIfRightsNotice(deps);
    let appeared = await assetExists(ref.name, deps);
    for (let i = 0; i < 13 && !appeared; i++) {
      await deps.sleep(3000);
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
async function closePicker(deps) {
  const { $$, waitFor, sleep, SELECTORS } = deps;
  if (!$$(SELECTORS.assetItem).length) return;
  closeOverlays(deps);
  await waitFor(() => $$(SELECTORS.assetItem).length === 0, 2000, 150).catch(() => {});
  await sleep(200);
}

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
    items: deps.$$(deps.SELECTORS.assetItem).length,
    overlays: document.querySelector(".cdk-overlay-container")?.children.length ?? -1,
    activo: a ? `${a.tagName}.${String(a.className || "").slice(0, 40)}` : "",
    foco: document.hasFocus(),
    oculto: document.hidden,
  };
}

async function insertMention(pm, ref, deps) {
  const { $$, waitFor, sleep, SELECTORS } = deps;
  const names = () => $$(SELECTORS.assetItem).map((el) => assetNameFromItemText(el.innerText));
  const findItem = () => $$(SELECTORS.assetItem).find((el) => assetNameFromItemText(el.innerText) === ref.name) || null;
  const chipsNamed = () => $$(SELECTORS.mentionChip).filter((s) => (s.innerText || "").trim() === ref.name).length;
  // Antes Flow enfocaba el buscador al abrir la lista; desde 2026-11-04 no: se enfoca aquí.
  const searchFocused = () => {
    const search = deps.$(SELECTORS.assetSearchInput);
    const step = pickerSearchStep({
      items: $$(SELECTORS.assetItem).length,
      hasSearch: !!search,
      focused: !!search && document.activeElement === search,
    });
    if (step === "enfocar") search.focus();
    return step === "listo";
  };
  const filter = mentionFilterText(ref.name);
  await closePicker(deps);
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
  const search = deps.$(SELECTORS.assetSearchInput);
  if (search) {
    if (search.value !== filter) search.value = filter;
    search.dispatchEvent(new Event("input", { bubbles: true }));
  }
  if (!(await waitFor(() => pickerFiltered(names(), filter) && findItem(), 5000, 200).catch(() => null))) return "no-filtra";
  await sleep(400); // que Flow termine de redibujar la lista antes de pulsar
  const item = findItem();
  if (!item) return "sin-activo";
  item.click();
  const ok = await waitFor(() => chipsNamed() > before, 4000, 150).catch(() => false);
  await closePicker(deps);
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
    await closePicker(deps);
    deps.$(deps.SELECTORS.clearPromptButton)?.click();
    await deps.sleep(400);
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
    await closePicker(deps);
    if (ok && mentionsMatch(refs.map((r) => r.name), readMentions(deps))) return;
    if (ok) reason = mentionFailStep(-1, "menciones-no-cuadran");
  }
  await closePicker(deps);
  deps.$(deps.SELECTORS.clearPromptButton)?.click(); // no dejar texto a medias en la caja
  // Solo se olvida la subida si el activo no aparecía en la lista; si el fallo fue al escribir
  // la mención, volver a abrir el menú «+» para comprobarlas no ayuda (era el «abre/añade» visto).
  if (/:sin-activo$|:no-filtra$/.test(reason)) await forgetAssets(refs).catch(() => {});
  const err = deps.failWith(`${REF_MENTION_FAILED}:${refs.map((r) => r.tag).join(",")}`, reason);
  if (lastMentionDiag && err.diag) err.diag.mencion = lastMentionDiag;
  throw err;
}
