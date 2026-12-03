// Foto→Vídeo (función 004). Verificado en vivo 2026-10-07 (docs/superpowers/notes/2026-10-07-foto-video-fase0.md):
//  - La imagen se sube como un activo más (soltarla sobre .ProseMirror: ensureAssets de flow-refs).
//  - En Vídeo → Fotogramas, pulsar la ranura «Iniciar» abre «Seleccionar una imagen de marco» con buscador;
//    pulsar el activo lo pone como primer fotograma. El uuid de su miniatura = el del chip de la ranura.
//  - «Borrar instrucción» quita prompt y fotograma; al generar Flow vacía ambos.
import { ensureAssets, forgetAssets, failIfRightsNotice } from "./flow-refs.js";
import { assetNameFromItemText, mediaIdFromUrl } from "../shared/flow-options.js";
import { frameCheck, forgetAssetAfter, frameEvidence } from "../shared/frames.js";
import { REF_MISSING, REF_UPLOAD_FAILED, FRAME_MISSING, FRAME_UPLOAD_FAILED, FRAME_NOT_SET } from "../shared/queue-model.js";

// Ranuras: 0 = «Iniciar», 1 = «Finalizar» (Historia: cambio de lugar/hora, visto en vivo 2026-10-28
// con Omni 1.1 Flash: el vídeo va de una imagen a la otra sin corte).
const slotAt = (deps, k) => deps.$$(deps.SELECTORS.frameSlot)[k] || null;
const startSlot = (deps) => slotAt(deps, 0);
function frameIdAt(deps, k) {
  const img = slotAt(deps, k)?.querySelector(deps.SELECTORS.frameChipImage);
  return img ? mediaIdFromUrl(img.currentSrc || img.src || "") : null;
}
const startFrameId = (deps) => frameIdAt(deps, 0);
// Vacías las dos (la de «Finalizar» puede no existir: cuenta como vacía).
const slotEmpty = (deps) => !!startSlot(deps)?.querySelector(deps.SELECTORS.frameEmptyChip) &&
  (!slotAt(deps, 1) || !!slotAt(deps, 1).querySelector(deps.SELECTORS.frameEmptyChip));

function closeOverlays(deps) {
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  deps.$(".cdk-overlay-backdrop")?.click();
}

// Deja la caja limpia: sin prompt y con la ranura «Iniciar» vacía.
async function clearComposer(deps) {
  closeOverlays(deps);
  await deps.sleep(200);
  deps.$(deps.SELECTORS.clearPromptButton)?.click();
  await deps.waitFor(() => slotEmpty(deps), 3000, 150).catch(() => {});
}

// 0.6.2 (frame-equivocado): lo que vio el selector en la última elección de cada ranura (para la telemetría).
const lastPick = [];

// Pone el activo `name` en la ranura k (0 «Iniciar», 1 «Finalizar»). Devuelve el uuid de su miniatura
// (o null si no se pudo).
async function pickFrame(name, deps, k = 0) {
  const { $, $$, waitFor, sleep, SELECTORS } = deps;
  const chip = slotAt(deps, k)?.querySelector(SELECTORS.frameEmptyChip);
  if (!chip) { lastPick[k] = { ranura: k, etapa: "sin-casilla" }; return null; }
  chip.click();
  const search = await waitFor(() => $(SELECTORS.assetSearchInput), 5000, 200).catch(() => null);
  if (!search) { lastPick[k] = { ranura: k, etapa: "sin-buscador" }; return null; }
  search.focus();
  search.value = name;
  search.dispatchEvent(new Event("input", { bubbles: true }));
  const item = await waitFor(
    () => $$(SELECTORS.assetItem).find((el) => assetNameFromItemText(el.innerText) === name) || null, 8000, 250,
  ).catch(() => null);
  if (!item) {
    lastPick[k] = { ranura: k, etapa: "sin-imagen", buscados: $$(SELECTORS.assetItem).length };
    closeOverlays(deps);
    return null;
  }
  await sleep(300); // que termine de redibujar la lista
  const id = mediaIdFromUrl(item.querySelector("img")?.src || "");
  const all = $$(SELECTORS.assetItem);
  const idOf = (el) => mediaIdFromUrl(el.querySelector("img")?.src || "");
  const same = all.filter((el) => assetNameFromItemText(el.innerText) === name);
  const pick = {
    ranura: k, etapa: "elegida", buscados: all.length, coincidencias: same.length, idsDistintos: new Set(same.map(idOf)).size,
    clase: String(item.className || ""),
    marcadoAntes: /selected|checked|active/i.test(String(item.className || "")) || item.getAttribute("aria-selected") === "true",
    agregar: false, sameIds: same.map(idOf), allIds: all.map(idOf),
  };
  lastPick[k] = pick;
  item.click();
  // Si el activo no estaba marcado, el clic solo lo marca (vista previa): confirmar con «Agregar a la instrucción».
  if (!(await waitFor(() => frameIdAt(deps, k), 1500, 150).catch(() => null))) {
    $(SELECTORS.assetAddToPrompt)?.click();
    pick.agregar = true;
  }
  if (!(await waitFor(() => frameIdAt(deps, k), 5000, 200).catch(() => null))) pick.etapa = "sin-ranura";
  if ($$(SELECTORS.assetItem).length) closeOverlays(deps);
  return id;
}

// ¿Está ya el activo en el proyecto? Se mira en el selector de la ranura «Iniciar» (verificado en vivo
// en modo Fotogramas; el menú «+» de las referencias puede no estar en este modo).
async function frameAssetExists(name, deps) {
  const { $, $$, waitFor, sleep, SELECTORS } = deps;
  failIfRightsNotice(deps);
  const chip = startSlot(deps)?.querySelector(SELECTORS.frameEmptyChip);
  if (!chip) return false;
  chip.click();
  const search = await waitFor(() => $(SELECTORS.assetSearchInput), 5000, 200).catch(() => null);
  let found = false;
  if (search) {
    search.focus();
    search.value = name;
    search.dispatchEvent(new Event("input", { bubbles: true }));
    await sleep(900);
    found = $$(SELECTORS.assetItem).some((el) => assetNameFromItemText(el.innerText) === name);
  }
  failIfRightsNotice(deps); // si salió mientras tanto, no cerrarlo (sería «Cancelar»)
  closeOverlays(deps);
  await sleep(300);
  return found;
}

const refOf = (f) => ({ tag: f.name, imageKey: f.imageKey, hash: f.hash, name: f.name, source: f.source || "frames" });

// Sube (si falta), pone el fotograma (y, si hay `endFrame`, la imagen final en «Finalizar»), escribe
// el prompt y VERIFICA todo. Un reintento; si no cuadra, lanza el código y NO se pulsa Generar.
// Devuelve los uuid de las miniaturas puestas (no son el resultado).
export async function prepareFrame(pm, prompt, frame, deps, endFrame = null) {
  const ref = refOf(frame);
  const refs = endFrame ? [ref, refOf(endFrame)] : [ref];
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
    deps.insertPrompt(pm, prompt);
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
