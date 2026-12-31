// Content script: automatiza el DOM de Google Flow para generar UNA imagen.
// Recibe MSG.GENERATE del background y responde con el resultado.
// Basado en el mapeo real de flow.google.com (ver docs/.../flow-dom-map.md).

import { SELECTORS } from "./selectors.js";
import { MSG } from "../shared/messages.js";
import {
  tileOutcome, newErrorTileAppeared, clickTookEffect, toggleLabel, directCommandFor,
  isNewMediaUrl, mediaIdFromUrl, escapeRe, showsUnusualActivity, hasNewUnusualWarning, isUnusualActivityText,
  isAllowedMediaUrl, isAgentChipOn, newTileImageForPrompt, newestNewTileIndex, tileMediaId, imageSrcForId,
  newestResultTile, domResultAllowed, isLowPriorityModel, needsLowPriorityText, directVideoUrl, finishedTileSrc,
  asbFullSizeUrl, pointInViewport, pickRenderedCandidate, finishedVideoThumb, prependedVideoTile, videoTileSrc,
  videoUrlPlan, finalVideoUrl, minWaitSec, usesDurationSlider, coerceDuration, labelShowsDuration,
  classifyComposer,
} from "../shared/flow-options.js";
import {
  REJECTED_BY_FLOW, VIDEO_NOT_DOWNLOADED, IMAGE_NOT_DOWNLOADED, UNUSUAL_ACTIVITY, NOT_IN_PROJECT,
  AGENT_MODE_ON, NEEDS_LOWER_PRIORITY, GENERATE_OFFSCREEN, STOPPED, DURATION_NOT_APPLIED,
  COMPOSER_UI_UNKNOWN, DIRECT_COMMAND_FAILED, generationErrorCode,
} from "../shared/queue-model.js";
import { TIMING_DEFAULTS } from "../shared/default-config.js";
import { ensureAssets, writePromptWithRefs, failIfRightsNotice } from "./flow-refs.js";
import { prepareFrame } from "./flow-frames.js";
import { storyMedia } from "./flow-story.js";
import { createFlowControls } from "./flow-controls.js";
import { createSettingsEngine } from "./flow-settings.js";
import {
  isVisible, visibleAll, iconTexts, activeDirectCommandLigature, composerSignals, composerKindNow,
  isDirectSurfaceNow, findSettingsSurface, blockingOverlays,
} from "./flow-dom.js";
// Anti-detection: comportamiento humano para interacciones DOM (v2.0 - mejorado)
import { 
  humanDelay, humanThinkingDelay, generateBezierPath, addJitter, HUMAN_DEFAULTS,
  gaussianNoise
} from "../shared/anti-detection.js";

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
// Marca que page-hook.js (mundo de la página) escribe en <html> con la versión del hook.
// El mundo aislado no ve window.__flowAutomatorHooked; leer el DOM sí refleja la realidad.
const PAGE_HOOK_ATTR = "data-flowforge-hook";
// Stop del usuario: corta las esperas del prompt en curso (se reinicia con cada GENERATE).
let aborted = false;
const sleep = (ms) => new Promise((r, j) => setTimeout(() => (aborted ? j(new Error(STOPPED)) : r()), ms));

// Delay humano para acciones DOM - usa distribución log-normal mejorada
const humanSleep = (baseMs, variance = 0.3) => humanDelay(baseMs, variance);

// Delay de "lectura/pensamiento" - distribución gamma
const humanThink = (baseMs, shape = 2) => humanThinkingDelay(baseMs, shape);

/**
 * Genera movimiento de ratón humano en el DOM (sin CDP)
 * Simula movimiento natural hacia un elemento antes de interactuar
 */
async function humanMoveToElement(el, currentPos = { x: window.innerWidth / 2, y: window.innerHeight / 2 }) {
  if (!el) return currentPos;
  const rect = el.getBoundingClientRect();
  const target = {
    x: rect.x + rect.width / 2 + gaussianNoise(2),
    y: rect.y + rect.height / 2 + gaussianNoise(2)
  };
  
  // Generar path de Bézier
  const path = generateBezierPath(currentPos, target, 15);
  
  // Simular movimiento disparando eventos mousemove
  for (const point of path) {
    const event = new MouseEvent('mousemove', {
      clientX: point.x,
      clientY: point.y,
      bubbles: true,
      cancelable: true
    });
    document.dispatchEvent(event);
    // Micro-pausa variable
    await new Promise(r => setTimeout(r, 3 + Math.random() * 5));
  }
  
  return target;
}

/**
 * Click humano en elemento DOM: movimiento natural → pausa lectura → click → pausa post-click
 */
async function humanClickElement(el) {
  if (!el) return false;
  try {
    // Scroll into view suavemente si hace falta
    const rect = el.getBoundingClientRect();
    const inView = rect.top >= 0 && rect.left >= 0 &&
                   rect.bottom <= window.innerHeight && rect.right <= window.innerWidth;
    if (!inView) {
      el.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      await humanSleep(300, 0.3);
    }
    
    // Movimiento natural hacia el elemento
    await humanMoveToElement(el);
    
    // Focus previo
    el.focus();
    
    // Pre-click pause: "lectura visual" antes de clickear (bimodal: rápido vs deliberado)
    const isDeliberate = Math.random() < 0.7;
    await humanThink(isDeliberate ? 150 : 60, isDeliberate ? 2 : 1.5);
    
    // Click nativo con micro-jitter en coordenadas
    const clickEvent = new MouseEvent('click', {
      clientX: rect.x + rect.width / 2 + gaussianNoise(1),
      clientY: rect.y + rect.height / 2 + gaussianNoise(1),
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1
    });
    el.dispatchEvent(clickEvent);
    
    // Post-click delay: "esperar feedback visual"
    await humanSleep(isDeliberate ? 120 : 60, 0.35);
    
    // 30% probabilidad de micro-movimiento post-click (verificación visual)
    if (Math.random() < 0.3) {
      const postEvent = new MouseEvent('mousemove', {
        clientX: rect.x + rect.width / 2 + gaussianNoise(3),
        clientY: rect.y + rect.height / 2 + gaussianNoise(3),
        bubbles: true
      });
      document.dispatchEvent(postEvent);
      await humanSleep(40, 0.3);
    }
    
    return true;
  } catch {
    return false;
  }
}

/**
 * Click en botón de overlay con delay extra (los overlays tardan en responder)
 * Más deliberado que click normal
 */
async function humanClickOverlay(el) {
  if (!el) return false;
  await humanMoveToElement(el);
  el.focus();
  // Overlay click: más pausa de "lectura" antes de clickear
  await humanThink(120, 2);
  el.click();
  await humanThink(180, 2);
  return true;
}

// --- Config viva (resiliencia) ---------------------------------------------------
// Empieza en los valores de siempre y se actualiza con la config que manda el background
// en cada GENERATE (ya validada desde la configuración local). Sin config = igual que antes.
const LIVE = { timings: { ...TIMING_DEFAULTS }, videoModelsWithOptions: undefined, imageModelMarker: "Nano Banana" };
function applyConfig(cfg) {
  if (!cfg) return;
  Object.assign(SELECTORS, cfg.selectors || {}); // mismo objeto que usa todo el content script
  Object.assign(LIVE.timings, cfg.timings || {});
  if (cfg.videoModelsWithOptions) LIVE.videoModelsWithOptions = cfg.videoModelsWithOptions;
  if (cfg.imageModelMarker) LIVE.imageModelMarker = cfg.imageModelMarker;
}
const markerRe = () => new RegExp(escapeRe(LIVE.imageModelMarker), "i");

// 0.8.26: controles del compositor (agente/comando directo/overlay) y motores de ajustes
// (panel migrado, panel clásico). Los motores llaman a prepareDirectFor antes de abrir ajustes.
const flowControls = createFlowControls({ $, $$, waitFor, humanClickElement, humanClickOverlay, humanSleep });
const {
  findAgentChip, agentChipState, closeAgentPanel, ensureAgentModeOff, settleComposerAfterRecovery,
  prepareDirectFor, openSettingsPane, closeSettingsStrict, closeSettingsBestEffort,
} = flowControls;
const { ensureGenerationSettings, ensureVideoSettings } = createSettingsEngine({
  controls: flowControls,
  deps: { $, waitFor, humanClickOverlay, humanSleep, uiSnapshot, LIVE },
});
const settingsLabelText = () => $(SELECTORS.settingsButton)?.innerText || "";

// Pide al background un clic REAL (de confianza) en unas coordenadas del viewport.
function requestTrustedClick(x, y) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: MSG.TRUSTED_CLICK, x: Math.round(x), y: Math.round(y) },
      (resp) => resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp)
    );
  });
}

// Pide al background un "hover" REAL (mouseMoved de confianza) en unas coordenadas.
function requestTrustedHover(x, y) {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { type: MSG.TRUSTED_HOVER, x: Math.round(x), y: Math.round(y) },
      (resp) => resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : resp)
    );
  });
}

// --- Escritura en el editor ProseMirror -------------------------------------
// Asignar .value o execCommand NO activa el botón Generar; Flow solo registra
// el texto ante escritura real. Un evento `paste` sintético sí lo activa.
// Versión humana: simula typing con delays variables + paste final
async function insertPrompt(pm, text) {
  pm.focus();
  const sel = window.getSelection();
  const range = document.createRange();
  range.selectNodeContents(pm);
  sel.removeAllRanges();
  sel.addRange(range); // seleccionar todo para que el paste reemplace lo previo

  // Simular "escritura" humana: borrar selección con backspace, luego paste
  await humanThink(100, 2);

  // Paste en chunks para simular entrada por partes (más realista para textos largos)
  const chunks = text.match(/.{1,200}/g) || [text];
  for (let i = 0; i < chunks.length; i++) {
    const dt = new DataTransfer();
    dt.setData("text/plain", i === 0 ? chunks[i] : chunks[i]); // reemplaza o añade
    const ev = new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true });
    pm.dispatchEvent(ev);
    
    // Delay variable entre chunks: más realista con distribución log-normal
    if (i < chunks.length - 1) {
      // Pausa más larga en límites de párrafo
      const chunk = chunks[i];
      const endsWithParagraph = /\n\s*$/.test(chunk);
      await humanThink(endsWithParagraph ? 200 : 140, endsWithParagraph ? 2.5 : 2);
    }
  }

  // Micro-pausa final para que Flow registre el input
  await humanThink(80, 2);
}

// Foto del estado de la interfaz para la telemetría cuando algo falla (la limpia sanitizeDiag
// en el background: solo iconos/etiquetas de los controles de Flow, nunca el prompt).
function uiSnapshot(paso) {
  const chip = findAgentChip();
  return {
    paso,
    etiqueta: $(SELECTORS.settingsButton)?.innerText ?? null,
    agente: chip ? isAgentChipOn(agentChipState(chip)) : undefined,
    chipAgente: chip
      ? { tag: chip.tagName, cls: String(chip.className), t: chip.innerText, p: chip.getAttribute("aria-pressed") ?? chip.getAttribute("aria-checked") ?? chip.getAttribute("aria-selected") }
      : undefined,
    toggles: $$(SELECTORS.overlayToggleButtons).map((b) => ({
      i: b.querySelector("mat-icon")?.textContent.trim() ?? "",
      t: b.innerText,
      c: b.getAttribute("aria-checked"),
    })),
    ancho: window.innerWidth,
    alto: window.innerHeight,
    // Dónde está el botón Generar y cuántas imágenes hay adjuntas en la caja (función 001).
    botonY: (() => { const r = $(SELECTORS.generateButton)?.getBoundingClientRect(); return r ? r.y + r.height / 2 : undefined; })(),
    adjuntos: $$("img[alt='Imagen del ingrediente']").filter((i) => !i.closest(SELECTORS.batchContainer)).length, // solo la caja, no las tarjetas
    cerca: nearPromptControls(),
  };
}

// Controles a la altura de la caja del prompt (fuera del menú y de las tarjetas): dónde puso Flow
// el selector de modo si no está en el menú. Sin los que llevan imagen (referencias del usuario).
function nearPromptControls() {
  const gen = $(SELECTORS.generateButton)?.getBoundingClientRect();
  if (!gen) return undefined;
  return $$("button, [role='tab'], [role='radio'], [role='switch'], mat-button-toggle, mat-chip-option")
    .filter((e) => {
      if (e.closest(".cdk-overlay-container") || e.closest(SELECTORS.batchContainer) || e.querySelector("img")) return false;
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.bottom > gen.top - 160 && r.top < gen.bottom + 40;
    })
    .slice(0, 20)
    .map((e) => ({
      i: e.querySelector("mat-icon")?.textContent.trim() ?? "",
      k: String(e.className).split(" ")[0] || e.tagName,
      t: (e.innerText || "").slice(0, 20),
      c: e.getAttribute("aria-pressed") ?? e.getAttribute("aria-checked") ?? e.getAttribute("aria-selected"),
    }));
}
const failWith = (code, paso) => Object.assign(new Error(code), { diag: uiSnapshot(paso) });

// --- Detección de resultado vía red -----------------------------------------
// La cuadrícula NO se actualiza en vivo de forma fiable. La señal robusta es la
// respuesta del RPC de generación, que contiene la URL firmada de la imagen.
// page-hook.js (inyectado en el mundo de la página) intercepta ese XHR y nos
// reenvía la URL por window.postMessage. Aquí la recogemos.
function injectPageHook() {
  const s = document.createElement("script");
  s.src = chrome.runtime.getURL("content/page-hook.js");
  (document.head || document.documentElement).appendChild(s);
  s.onload = () => s.remove();
}

let imageUrlWaiters = [];
window.addEventListener("message", (e) => {
  if (e.source !== window) return;
  const d = e.data;
  if (d && d.__flowAutomator && d.url) {
    for (const w of imageUrlWaiters.slice()) w(d.url);
  }
});

// La URL que sale de la RESPUESTA de red viene SIN firma (solo `Expires`, sin
// `KeyName`/`Signature`) → da 403 al descargar. Flow firma la URL en el frontend
// al pintar el grid, así que la URL DESCARGABLE es la del <img> del grid.
// Se busca el <img> cuya src contenga el id: vale el ya cargado o, si está fuera de la
// vista (carga diferida), el que ya lleva la URL firmada (ver signedImageSrc).
// Las miniaturas de referencias de una tarjeta llevan URL de imagen igual que un resultado:
// se excluyen siempre (si no, se descargaba la foto de referencia en vez de la generada).
const isChipImg = (el) => !!el.closest(SELECTORS.ingredientChip);
const nonChipImgs = (root = document) => [...root.querySelectorAll("img")].filter((i) => !isChipImg(i));

// 0.6.4: sin puntos en Flow, el botón Generar pasa a ser un candado con «🔒 Selecciona el modelo Lower Priority
// para generar»: pulsarlo no genera nada. Se mira tras elegir el modelo y justo antes de pulsar Generar.
async function failIfNeedsLowPriority() {
  await humanSleep(300, 0.3); // Flow tarda un instante en pintar el candado tras cambiar de modelo
  if (needsLowPriorityText(document.body?.innerText || "")) throw failWith(NEEDS_LOWER_PRIORITY, "candado");
}
// 0.6.3: ids de las imágenes ya entregadas en esta sesión de la página: ninguna puede volver a ser
// el resultado de otro prompt (en la prueba de 35 se repitió la del prompt anterior).
const pastResultIds = new Set();
function rememberResult(signalId, url) {
  const tile = resultTiles().find((t) => t.src === url || asbFullSizeUrl(t.src) === url);
  for (const id of [signalId, tile?.id, mediaIdFromUrl(url)]) if (id) pastResultIds.add(id);
}
// 0.6.3: cada <img> con su id FIJO (data-media-id; el del enlace /asb/ cambia al repintarse).
const imgInfo = (i) => {
  const src = i.currentSrc || i.src || "";
  return { id: tileMediaId({ dataId: i.dataset?.mediaId, src }), src, loaded: i.complete && i.naturalWidth > 0 };
};
// Tarjetas de resultado de la cuadrícula en orden del DOM (lo nuevo arriba), sin referencias.
const resultTiles = () => $$(SELECTORS.resultTileImage).filter((i) => !isChipImg(i)).map(imgInfo);
// Ids de todo lo que hay pintado (imágenes y vídeos): por su data-media-id y por su enlace.
// 0.6.4: la cuadrícula es una lista virtual: si el usuario bajó con el scroll, la tarjeta nueva (arriba) no está
// pintada y no se reconoce (cliente: 3 imágenes «no se pudo descargar» seguidas). Se sube antes de mirar.
async function scrollGridTop() {
  const sc = $(SELECTORS.gridScroller);
  if (!sc || sc.scrollTop <= 0) return;
  // Scroll suave humano
  sc.scrollTo({ top: 0, behavior: "smooth" });
  await humanSleep(700, 0.3);
}
const gridScrollTop = () => Math.round($(SELECTORS.gridScroller)?.scrollTop || 0);
// Títulos de las tarjetas de vídeo en orden (lo nuevo arriba) y su miniatura.
const videoTilesNow = () => $$(SELECTORS.videoTile).map((t) => {
  const i = t.querySelector("img");
  return { label: (t.closest(SELECTORS.gridTile)?.getAttribute("aria-label") || "").trim(), thumb: i?.currentSrc || i?.src || "" };
});
const pageMediaIds = () => $$("img, video").flatMap((e) => [e.dataset?.mediaId, mediaIdFromUrl(e.currentSrc || e.src || "")]).filter(Boolean);

function gridImageSrc(imageId, knownIds, refIds) {
  // La imagen que dijo la red, casada por su id; si no aparece, solo la tarjeta de arriba (nueva y cargada).
  return imageSrcForId(nonChipImgs().map(imgInfo), imageId) || newestResultTile(resultTiles(), knownIds, refIds);
}
async function findGridUrl(imageId, timeoutMs, knownIds, refIds) {
  if (!imageId) return null;
  const url = await waitFor(() => gridImageSrc(imageId, knownIds, refIds), timeoutMs, 500).catch(() => null);
  if (url) return url;
  // Segunda oportunidad: llevar a la vista la tarjeta más nueva para que Flow pinte su imagen.
  await scrollGridTop();
  $(SELECTORS.batchContainer)?.scrollIntoView({ block: "center" });
  return waitFor(() => gridImageSrc(imageId, knownIds, refIds), 5000, 500).catch(() => null);
}

// Resuelve con la próxima URL del medio pedido (image|video) que llegue del hook,
// o rechaza al vencer el tiempo (o si se detecta cuota).
// strictPrompt (generación con referencias): la red NO sirve de señal. Por ella llegan también
// las miniaturas de referencia y, tras recargar la página, las URLs de imágenes viejas del
// proyecto (se tomaba una como resultado y no se descargaba la primera imagen). Solo cuenta la
// tarjeta de ESTE prompt terminada con una imagen nueva (finishedTileSrc).
// En vista de CUADRÍCULA no hay tarjeta con texto: vale una URL nueva de la red que ya esté
// pintada y no sea una referencia del prompt (refIds = data-mention-id de las menciones).
// 0.6.2: lo que había en la cuadrícula al dar timeout (solo números, para la telemetría).
function waitSnapshot(timeoutMs, knownIds, refIds) {
  const imgs = $$(SELECTORS.resultTileImage).filter((i) => !isChipImg(i));
  const loaded = imgs.filter((i) => i.complete && i.naturalWidth > 0);
  const nuevas = loaded.map((i) => imgInfo(i).id).filter((id) => id && !knownIds?.has(id) && !refIds?.has(id));
  return {
    limite: timeoutMs / 1000, tarjetas: $$(SELECTORS.batchContainer).length, imgs: imgs.length, cargadas: loaded.length,
    nuevas: nuevas.length, pendientes: $$(SELECTORS.tilePending).length, videos: $$(SELECTORS.videoTile).length,
    scroll: gridScrollTop(),
  };
}
function waitForNextMediaUrl(mode, timeoutMs, knownIds, unusualBefore = new Set(), strictPrompt = null, refIds = new Set(), videoCountBefore = null, pendingBefore = new Set(), videoLabelsBefore = []) {
  return new Promise((resolve, reject) => {
    let done = false;
    let sawNewPending = false; // 0.6.3: se vio la tarjeta «cargando» de ESTA generación
    const candidates = []; // URLs nuevas llegadas por red (solo modo estricto)
    const accept = (url) => {
      done = true;
      finish();
      resolve(url);
    };
    const onUrl = (url) => {
      if (!isNewMediaUrl(mode, url, knownIds)) return; // miniatura /image/ de un vídeo, o un medio que ya estaba
      if (done) return;
      if (strictPrompt) candidates.push(url);
      else accept(url);
    };
    const checkTile = () => {
      const tiles = $$(SELECTORS.batchContainer).map((b) => ({
        prompt: b.querySelector(SELECTORS.tilePromptText)?.textContent || "",
        pending: !!b.querySelector(SELECTORS.tilePending),
        srcs: nonChipImgs(b).map((i) => i.currentSrc || i.src || ""),
      }));
      const src = finishedTileSrc(tiles, strictPrompt, knownIds);
      if (src) return accept(src);
      if (!candidates.length) return;
      // Imágenes de las tarjetas del grid en orden (lo nuevo arriba), sin miniaturas de referencia.
      const rendered = resultTiles().map((t) => t.id).filter(Boolean); // 0.6.3: id fijo (data-media-id)
      const id = pickRenderedCandidate(candidates.map(mediaIdFromUrl), rendered, refIds);
      if (id) accept(candidates.find((u) => mediaIdFromUrl(u) === id));
    };
    imageUrlWaiters.push(onUrl);
    const t0 = Date.now();
    const iv = setInterval(() => {
      if (done) return;
      if (strictPrompt) {
        checkTile();
        if (done) return;
      }
      // Respaldo por DOM: la red puede no entregar la URL (p. ej. en vista cuadrícula), y la imagen
      // ya está hecha en segundos → sin esto se esperaba hasta el timeout. La imagen nueva terminada
      // es la tarjeta de ARRIBA, cargada, con id fijo no conocido (y que no sea una referencia).
      // 0.6.3: nunca una de más abajo (lista virtual/repintada: se tomaba una imagen VIEJA).
      if (!sawNewPending && $$(SELECTORS.tilePending).some((p) => !pendingBefore.has(p))) sawNewPending = true;
      if (mode === "image" && domResultAllowed({ sawNewPending, elapsedMs: Date.now() - t0 })) {
        const url = newestResultTile(resultTiles(), knownIds, refIds);
        if (url) return accept(url);
      }
      // 0.6.2: Flow 20261030 ya no manda el vídeo por la red; terminó cuando aparece su tarjeta en la cuadrícula.
      if (mode === "video" && videoCountBefore != null) {
        const tilesNow = videoTilesNow();
        const thumb = finishedVideoThumb({
          thumbs: tilesNow.map((t) => t.thumb),
          countBefore: videoCountBefore,
          pending: $$(SELECTORS.tilePending).length,
          knownIds,
        }) || prependedVideoTile(videoLabelsBefore, tilesNow); // 0.6.4: proyectos grandes (lista virtual)
        if (thumb) return accept(thumb);
      }
      if (aborted) {
        done = true;
        finish();
        reject(new Error(STOPPED));
      } else if (hasNewUnusualWarning(warningCandidates(), unusualBefore)) {
        done = true;
        finish();
        reject(new Error(UNUSUAL_ACTIVITY));
      } else if (quotaVisible()) {
        done = true;
        finish();
        reject(new Error("quota"));
      } else if (Date.now() - t0 >= timeoutMs) {
        done = true;
        finish();
        const err = failWith("timeout", "espera");
        err.diag.espera = waitSnapshot(timeoutMs, knownIds, refIds); // 0.6.2: qué había al rendirse
        reject(err);
      }
    }, 700);
    function finish() {
      clearInterval(iv);
      imageUrlWaiters = imageUrlWaiters.filter((w) => w !== onUrl);
    }
  });
}

// Dónde puede salir el aviso de "actividad inusual": las tarjetas del grid y los avisos
// emergentes. Se mira el texto COMPLETO de cada uno (aunque lleve enlaces o iconos dentro)
// y la clave es el propio elemento, para comparar por identidad con los de antes de generar.
function warningCandidates() {
  const tiles = $$(SELECTORS.batchContainer).map((el) => ({
    key: el,
    text: el.textContent,
    prompt: el.querySelector(SELECTORS.tilePromptText)?.textContent || "",
  }));
  const alerts = $$('[role="alert"], .mat-mdc-snack-bar-label').map((el) => ({ key: el, text: el.textContent, prompt: "" }));
  return [...tiles, ...alerts, ...pageWarningCandidates()];
}

// En la vista CUADRÍCULA no hay .batch-container: el aviso de Google sale dentro de la miniatura y no se veía
// (el lote seguía y solo daba «tiempo agotado», visto con un cliente 2026-10-06). Se busca el texto del aviso en
// TODA la página; la clave es la tarjeta que lo contiene. Lo que esté dentro de la caja del prompt no cuenta.
let currentPrompt = "";
function pageWarningCandidates() {
  const found = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (isUnusualActivityText(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement;
    if (!el) continue;
    const key = el.closest(`${SELECTORS.batchContainer}, flow-image-tile, flow-video-tile, [role="alert"], .mat-mdc-snack-bar-label`) || el;
    found.set(key, {
      key,
      text: key.textContent,
      prompt: key.querySelector?.(SELECTORS.tilePromptText)?.textContent || currentPrompt,
      inPrompt: !!el.closest(SELECTORS.promptInput),
    });
  }
  return [...found.values()];
}

// Elementos que YA mostraban el aviso antes de pulsar Generar (no cuentan como aviso nuevo).
function unusualWarningsNow() {
  return new Set(warningCandidates().filter((c) => showsUnusualActivity(c.text, c.prompt)).map((c) => c.key));
}

function quotaVisible() {
  // Best-effort: Flow no expone un selector estable de cuota. Buscamos texto corto de alerta.
  const alerts = [...document.querySelectorAll('[role="alert"], .mat-mdc-snack-bar-label')];
  return alerts.some((a) => /(l[íi]mite|limit|sin cr[ée]dito|no credits|quota|agotad)/i.test(a.innerText || ""));
}

// (0.8.26) El apagado del modo agente/cierre del panel vive en flow-controls.js.
// ¿La caja está en modo vídeo? En la superficie con comando directo lo dice su chip
// (/video, /animate); en el resto, la etiqueta del botón de ajustes (sin el marcador de imagen).
function isVideoLabel() {
  const lig = activeDirectCommandLigature();
  if (lig === "videocam" || lig === "motion_blur") return true;
  if (lig === "image") return false;
  return !markerRe().test($(SELECTORS.settingsButton)?.innerText || "");
}

// --- Ciclo de una generación -------------------------------------------------
export async function generateOnce(prompt, maxTimeSec, opts = {}) {
  const video = opts.mode === "video";
  currentPrompt = String(prompt || ""); // su texto en una tarjeta no es un aviso de Google
  // Fuera de un proyecto (p. ej. en la lista de proyectos) no hay caja de prompt ni ajustes.
  if (!$(SELECTORS.promptInput) && !$(SELECTORS.settingsButton)) throw failWith(NOT_IN_PROJECT, "fuera");
  failIfRightsNotice({ failWith }); // aviso de derechos abierto: lo decide el usuario (no cerrarlo)
  if (!(await ensureAgentModeOff())) throw failWith(AGENT_MODE_ON, "agente");
  // 0.8.26: tras apagar el agente, dejar que el compositor se asiente y clasificarlo. Si sigue
  // en modo agente/panel o es solo-agente/desconocido, no se toca nada ni se gasta un crédito.
  const composerKind = await settleComposerAfterRecovery();
  if (composerKind === "agent_panel" || composerKind === "agent_mode") throw failWith(AGENT_MODE_ON, "agente");
  if (composerKind === "agent_only" || composerKind === "unknown") throw failWith(COMPOSER_UI_UNKNOWN, "compositor");
  // Comando directo esperado en el compositor agent-centric (/image, /video o /animate).
  const expectedLig = directCommandFor(video ? "video" : "image", {
    subMode: video ? (opts.frame ? "frames" : "ingredients") : undefined,
  });

  // Sin el modo pedido confirmado no se genera (evita gastar créditos en el medio equivocado).
  const applied = video
    ? await ensureVideoSettings({
        aspectRatio: opts.aspectRatio,
        model: opts.videoModel,
        resolution: opts.videoResolution,
        duration: opts.videoDuration,
        subMode: opts.frame ? "frames" : "ingredients",
      })
    : await ensureGenerationSettings({ aspectRatio: opts.aspectRatio, model: opts.model });
  if (!applied.ok) {
    const e = failWith(applied.error || "ajustes-no-aplicados", "ajustes");
    e.diag = { ...(applied.diag || e.diag || {}), notes: applied.notes || [] };
    throw e;
  }
  if (video) await failIfNeedsLowPriority(); // 0.6.4: sin puntos Flow pone un candado (no gastar el tiempo máximo)
  // 0.8.26: verificación final del compositor. Primero el estado del modo agente (nunca se
  // genera con el agente encendido); después, en la superficie con comando directo, que el chip
  // siga siendo el pedido y el botón de ajustes esté visible.
  const postKind = composerKindNow();
  if (postKind === "agent_panel" || postKind === "agent_mode") throw failWith(AGENT_MODE_ON, "verificacion-agente");
  if (postKind === "agent_only" || postKind === "unknown") throw failWith(COMPOSER_UI_UNKNOWN, "verificacion-compositor");
  if (postKind === "direct_command" || isDirectSurfaceNow()) {
    if (activeDirectCommandLigature() !== expectedLig || !isVisible($(SELECTORS.settingsButton))) {
      throw failWith(`${DIRECT_COMMAND_FAILED}:${expectedLig}:verificacion`, "verificacion-directo");
    }
  } else {
    // La etiqueta del botón de ajustes ("Nano Banana … · x1" / "Video · 720p …") confirma el modo.
    // Flow puede tardar en refrescarla tras cerrar el menú: se espera hasta 2 s antes de fallarlo.
    const modeOk = () => markerRe().test($(SELECTORS.settingsButton)?.innerText || "") !== video;
    if (!(await waitFor(modeOk, 2000, 150).catch(() => false))) {
      throw failWith(video ? "modo-video-no-aplicado" : "modo-imagen-no-aplicado", "etiqueta");
    }
    // 0.6.5: con Omni 1.2, comprobación final con el menú cerrado. El panel migrado ya confirmó
    // la duración con su propia lectura de la barra/etiqueta; aquí solo aplica al panel clásico.
    if (applied.surface !== "migrated" && video && opts.videoDuration && usesDurationSlider(opts.videoModel)) {
      const label = coerceDuration(opts.videoDuration, opts.videoModel);
      if (!(await waitFor(() => labelShowsDuration(settingsLabelText(), label), 2000, 150).catch(() => false))) {
        throw failWith(`${DURATION_NOT_APPLIED}:${label}`, "etiqueta-duracion");
      }
    }
  }

  const pm = $(SELECTORS.promptInput);
  if (!pm) throw failWith("no-prompt-input", "sin-prompt");
  let frameIds = [];
  if (opts.frame) {
    // Foto→Vídeo (004): imagen en «Iniciar» + prompt, verificados antes de gastar créditos.
    const deps = { $, $$, sleep, waitFor, failWith, SELECTORS, insertPrompt, isVideoLabel };
    frameIds = await prepareFrame(pm, prompt, opts.frame, deps, opts.endFrame || null);
  } else if (opts.refs?.length) {
    // Referencias (001 imagen, 003 vídeo en modo Ingredientes): subir lo que falte y escribir con
    // menciones verificadas. La foto mencionada pasa a ser ingrediente del vídeo (visto en vivo 2026-10-06).
    const deps = { $, $$, sleep, waitFor, failWith, SELECTORS };
    await ensureAssets(opts.refs, deps);
    await writePromptWithRefs(pm, prompt, opts.refs, deps);
  } else {
    await insertPrompt(pm, prompt); // esperar a que Flow registre el texto antes de generar
  }

  // Esperar a que el botón se habilite (el registro del texto es asíncrono)
  const genBtn = await waitFor(() => {
    const b = $(SELECTORS.generateButton);
    return b && !b.disabled ? b : null;
  }, LIVE.timings.buttonEnableMs).catch(() => null);
  if (!genBtn) throw failWith("boton-generar-no-activo", "boton-generar");

  // Señal de "terminó": la respuesta de red (page-hook) llega cuando el servidor
  // tiene lista la imagen NUEVA y trae su identificador. El hook deduplica, así
  // que lo primero que llega tras pulsar es la imagen recién generada.
  // Medios que ya estaban en el grid: si Flow reenvía el listado, no son el resultado.
  // 0.6.3: también el data-media-id (fijo) y TODO lo ya descargado en esta sesión (nunca se repite).
  await scrollGridTop(); // 0.6.4: que la tarjeta nueva salga pintada (lista virtual)
  const knownIds = new Set([...pageMediaIds(), ...pastResultIds]);
  for (const id of frameIds) knownIds.add(id); // las miniaturas de los fotogramas no son el resultado
  const unusualBefore = unusualWarningsNow();
  const withRefs = !video && !!opts.refs?.length;
  // Ids de las referencias mencionadas (= uuid de su imagen): nunca son el resultado. Se leen
  // antes de pulsar Generar (después Flow vacía la caja).
  const refIds = new Set($$(SELECTORS.mentionChip).map((s) => s.getAttribute("data-mention-id")).filter(Boolean));
  // Tarjetas cargando y de error que ya había: las nuevas son de esta generación (vista Cuadrícula).
  const tilesBefore = { pending: new Set($$(SELECTORS.tilePending)), errors: new Set($$(SELECTORS.errorTile)) };
  const videoCountBefore = video ? $$(SELECTORS.videoTile).length : null; // 0.6.2: fin del vídeo por la cuadrícula
  const videoLabelsBefore = video ? videoTilesNow().map((t) => t.label) : []; // 0.6.4: vídeo nuevo arriba
  const lowPriority = video && isLowPriorityModel(opts.videoModel); // 0.6.4: cola lenta de Google
  const doneSignal = waitForNextMediaUrl(video ? "video" : "image", minWaitSec(maxTimeSec, video, { lowPriority }) * 1000, knownIds, unusualBefore, withRefs ? prompt : null, refIds, videoCountBefore, tilesBefore.pending, videoLabelsBefore);
  doneSignal.catch(() => {}); // si el clic falla, no dejar una promesa rechazada sin manejar
  // El rechazo se vigila desde ANTES del clic: uno temprano ya no se pierde.
  const rejection = watchForRejection(prompt, tilesBefore);
  rejection.promise.catch(() => {});

  // Flow exige un clic REAL (trusted) para generar; un content script no puede
  // emitirlo. Se lo pedimos al background, que lo hace vía chrome.debugger sobre
  // las coordenadas del botón (centro del rect, en CSS px del viewport).
  try {
    let rect = genBtn.getBoundingClientRect();
    const inView = (r) => pointInViewport(r.x + r.width / 2, r.y + r.height / 2, window.innerWidth, window.innerHeight);
    if (!inView(rect)) {
      // La barra de Flow puede crecer (imagen adjunta) y sacar el botón por abajo en ventanas bajas.
      genBtn.scrollIntoView({ block: "nearest", inline: "nearest" });
      await sleep(400);
      rect = genBtn.getBoundingClientRect();
      if (!inView(rect)) throw failWith(GENERATE_OFFSCREEN, "boton-fuera");
    }
    const clickResp = await requestTrustedClick(rect.x + rect.width / 2, rect.y + rect.height / 2);
    if (!clickResp?.ok) {
      const e = failWith("clic-generar-fallo:" + (clickResp?.error || "?"), "clic");
      e.diag.error = clickResp?.error || "?"; // mensaje de Chrome (antes se perdía en la telemetría)
      throw e;
    }
    // ¿Entró el clic? Si Flow no muestra nada (sin tarjeta nueva y el prompt sigue en la caja), se
    // avisa ya en vez de esperar el máximo. NUNCA se vuelve a pulsar aquí: con Flow ocupado (justo al
    // terminar el prompt anterior) el primer clic puede tardar en verse y un segundo clic generaba dos
    // veces (visto 2026-10-27; en vídeo serían créditos dobles).
    const tookEffect = () => clickTookEffect({
      newPending: $$(SELECTORS.tilePending).some((p) => !tilesBefore.pending.has(p)),
      newError: $$(SELECTORS.errorTile).some((e) => !tilesBefore.errors.has(e)),
      boxText: $(SELECTORS.promptInput)?.innerText,
    });
    if (!(await waitFor(() => tookEffect() || null, LIVE.timings.clickEffectMs ?? 15000, 250).catch(() => null))) {
      throw failWith("clic-generar-fallo:sin-efecto", "clic-sin-efecto");
    }
    const signalUrl = await Promise.race([doneSignal, rejection.promise]);

    // La URL de la respuesta NO es descargable (viene sin firma → 403). La URL
  // válida es la del <img> del grid, que Flow firma al renderizar. Casamos por id.
  // El nombre del archivo lo fuerza el background con onDeterminingFilename (Chrome
  // ignora el filename de download() al bajar data: URLs y usa el uuid de la URL).
  const mediaId = mediaIdFromUrl(signalUrl);
  if (video) {
    // 1) La URL de la red YA viene firmada y completa (desde que el hook des-escapa los dos
    //    niveles): se descarga tal cual. Verificado en vivo 2026-10-19 (200 video/mp4).
    // 2) Respaldo: buscar el clip en el grid y hacer hover (frágil: a veces Flow no carga el
    //    <video> firmado, sobre todo tras re-pintar la lista).
    const url = directVideoUrl(signalUrl) || await findSignedVideoUrl(mediaId, knownIds);
    if (!url) throw failWith(VIDEO_NOT_DOWNLOADED, "sin-url-video"); // permanente: reintentar lo regeneraría
    const value = await readyFinalVideo(url);
    return { kind: "url", value, media: "video" };
  }
  let gridUrl = await findGridUrl(mediaId, LIVE.timings.gridUrlMs, knownIds, refIds);
  // Enlace /asb/ del grid (tamaño reducido): pedirlo a resolución completa.
  if (gridUrl) gridUrl = asbFullSizeUrl(gridUrl) || gridUrl;
  // Plan B: Flow re-pintó la lista y la imagen nueva lleva el enlace /asb/ (sin el id):
  // la tarjeta nueva con el mismo prompt, a resolución completa.
  if (!gridUrl) {
    const tiles = () => $$(SELECTORS.batchContainer).map((b) => ({
      // Con referencias la primera parte del texto es el prompt hasta la primera mención.
      prompt: b.querySelector(SELECTORS.tilePromptText)?.textContent || "",
      src: nonChipImgs(b)[0]?.src || "",
    }));
    gridUrl = await waitFor(() => newTileImageForPrompt(tiles(), prompt, knownIds, withRefs), 5000, 500).catch(() => null);
  }
  // Plan C (vista CUADRÍCULA, sin .batch-container ni texto del prompt; o lista re-pintada a /asb/):
  // la imagen generada es la tarjeta MÁS NUEVA del grid cuyo id no estaba antes de generar.
  if (!gridUrl) {
    gridUrl = await waitFor(() => newestResultTile(resultTiles(), knownIds, refIds), 6000, 500).catch(() => null);
  }
  // Sin ninguna de las tres NO se descarga la URL de la red (da 403 y se guardaba un .xml de error).
  if (!gridUrl) {
    const e = failWith(IMAGE_NOT_DOWNLOADED, "sin-url-firmada");
    // 0.6.4: qué había (¿estaba la imagen de la red en la página? ¿cuadrícula bajada con el scroll?)
    e.diag.espera = { ...waitSnapshot(0, knownIds, refIds), idEnPagina: nonChipImgs().some((i) => imgInfo(i).id === mediaId) ? 1 : 0 };
    throw e;
  }
  rememberResult(mediaId, gridUrl);
  return { kind: "url", value: gridUrl, media: "image" };
  } finally {
    rejection.stop();
  }
}

// Detecta que Flow RECHAZÓ el prompt (p. ej. por políticas) sin esperar al timeout.
// Observado en vivo (2026-09-28): la tarjeta nueva sale arriba del grid con un
// porcentaje de carga (.loading-percentage) y al terminar pasa a tener <img>. Si
// queda sin ninguno de los dos, es un rechazo. Solo se da por rechazo si ANTES la
// vimos cargando (no confundir con un rechazo viejo del mismo prompt) y si el
// estado se mantiene 3 comprobaciones seguidas (no confundir con la transición).
// Vista CUADRÍCULA (sin .batch-container ni texto del prompt en la tarjeta rechazada): una
// carga nueva seguida de un flow-error-tile nuevo es el rechazo (2 comprobaciones seguidas).
function watchForRejection(prompt, tilesBefore = { pending: new Set(), errors: new Set() }, intervalMs = 1000) {
  let timer = null;
  const promise = new Promise((_, reject) => {
    const text = prompt.trim();
    let seenPending = false, failedTicks = 0, sawNewPending = false, errorTicks = 0;
    timer = setInterval(() => {
      if ($$(SELECTORS.tilePending).some((p) => !tilesBefore.pending.has(p))) sawNewPending = true;
      const errors = $$(SELECTORS.errorTile);
      if (newErrorTileAppeared({ errorKeys: errors, errorKeysBefore: tilesBefore.errors, sawNewPending })) {
        if (++errorTicks >= 2) {
          const t = errors[0]?.textContent; // el error nuevo es el primero (lo más reciente)
          reject(new Error(isUnusualActivityText(t) ? UNUSUAL_ACTIVITY : REJECTED_BY_FLOW));
          return;
        }
      } else errorTicks = 0;
      const tile = $$(SELECTORS.batchContainer).find(
        (b) => b.querySelector(SELECTORS.tilePromptText)?.textContent.trim() === text
      );
      if (!tile) return;
      // Imagen pendiente: porcentaje. Vídeo pendiente: flow-pending-tile (sin porcentaje).
      const outcome = tileOutcome({
        hasImg: !!tile.querySelector("video") || nonChipImgs(tile).length > 0,
        loading: !!tile.querySelector(SELECTORS.tilePending),
      });
      if (outcome === "pending") { seenPending = true; failedTicks = 0; return; }
      // Solo si ANTES la vimos cargando: una tarjeta vieja del mismo prompt con el aviso no
      // es la de esta generación (al reanudar un lote pausado sigue en el grid).
      if (outcome === "failed" && seenPending && showsUnusualActivity(tile.textContent, text)) {
        reject(new Error(UNUSUAL_ACTIVITY));
        return;
      }
      failedTicks = outcome === "failed" && seenPending ? failedTicks + 1 : 0;
      if (failedTicks >= 3) reject(new Error(REJECTED_BY_FLOW));
    }, intervalMs);
  });
  return { promise, stop: () => clearInterval(timer) };
}

// La URL del vídeo que llega por red viene sin firma (403). La firmada solo aparece
// en el <video> de la tarjeta tras un hover REAL (los eventos sintéticos no sirven,
// verificado 2026-09-28). La tarjeta se reconoce por el uuid en su miniatura.
// id = uuid del vídeo (de la señal de red): se exige /video/<id>. matchId null = la tarjeta se
// encontró por posición (la más nueva), así que vale cualquier /video/ firmado de ESA tarjeta.
// 0.6.2: Flow 20261030 pone en el <video> un enlace /asb/ (redirige a googlevideo.com): también vale.
function signedVideoSrc(tile, matchId) {
  const v = tile.querySelector("video");
  return videoTileSrc(v?.currentSrc || v?.src || "", matchId);
}
// 0.6.4: ¿ya existe el mp4 definitivo (formato 22)? Un <video> fuera de la vista lee solo sus metadatos:
// si aún no existe, Google responde error enseguida (visto en vivo con un formato inexistente: ~0,3 s).
function videoUrlLoads(src, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.muted = true;
    v.preload = "metadata";
    v.style.cssText = "position:fixed;left:-9999px;top:0;width:10px;opacity:0;pointer-events:none";
    const done = (ok) => { clearTimeout(timer); v.removeAttribute("src"); v.load(); v.remove(); resolve(ok); };
    const timer = setTimeout(() => done(false), timeoutMs);
    v.onloadedmetadata = () => done(v.duration > 0);
    v.onerror = () => done(false);
    v.src = src;
    document.body.appendChild(v);
  });
}

// Si el mp4 definitivo (22) ya existe se usa; si no, el enlace de siempre al momento. 0.6.3.2 esperaba hasta
// 6 min al 22 y la historia se quedaba minutos en «haciendo vídeo» (prueba del usuario 2026-11-03); desde
// 0.6.3.3 el vídeo se baja como el reproductor de la página, que acepta el formato que haya.
async function readyFinalVideo(url, maxMs = 0) {
  const final = finalVideoUrl(url);
  if (!final) return url;
  const end = Date.now() + maxMs;
  for (;;) {
    if (await videoUrlLoads(final)) return final;
    if (Date.now() + 10000 > end) {
      console.warn("[FlowForge] el vídeo definitivo (22) no llegó a tiempo; se usa el enlace original");
      return url;
    }
    await humanSleep(10000, 0.2);
  }
}

async function findSignedVideoUrl(id, knownIds) {
  if (!id) return null;
  const videoTiles = () => $$(SELECTORS.videoTile);
  // 1) Por id: la tarjeta cuya miniatura trae el id (caso fresco: flow-content con uuid).
  let tile = await waitFor(
    () => videoTiles().find((t) => (t.querySelector("img")?.src || "").includes(id)) || null,
    LIVE.timings.videoTileMs,
    500
  ).catch(() => null);
  let matchId = id;
  // 2) Fallback: el grid se re-pintó a /asb/ (la miniatura ya no trae el id) → la tarjeta MÁS
  //    NUEVA cuya miniatura no estaba antes de generar. Antes esto daba «vídeo no se pudo descargar».
  if (!tile) {
    const idx = await waitFor(() => {
      const thumbs = videoTiles().map((t) => { const i = t.querySelector("img"); return i?.currentSrc || i?.src || ""; });
      const n = newestNewTileIndex(thumbs, knownIds);
      return n >= 0 ? n : null;
    }, 6000, 500).catch(() => null);
    if (idx == null) return null;
    tile = videoTiles()[idx] || null;
    matchId = null; // encontrada por posición: aceptar cualquier /video/ firmado de ESA tarjeta
  }
  if (!tile) return null;
  const plan = videoUrlPlan({ mobile: !!tile.querySelector(".container.mobile") });
  if (plan.includes("hover")) {
    for (let attempt = 0; attempt < 2; attempt++) {
      tile.scrollIntoView({ block: "center", behavior: "smooth" });
      await humanSleep(400, 0.3);
      const r = tile.getBoundingClientRect();
      await requestTrustedHover(r.x + r.width / 2, r.y + r.height / 2);
      const url = await waitFor(() => signedVideoSrc(tile, matchId), LIVE.timings.signedVideoMs, 500).catch(() => null);
      if (url) return url;
    }
  }
  return plan.includes("abrir") ? videoUrlFromDetail(tile) : null;
}

// Abre la tarjeta del vídeo (vista de detalle de Flow), lee el enlace firmado de su <video> y vuelve a
// la cuadrícula. Es lo mismo que haría el usuario a mano; no gasta créditos (verificado en vivo 2026-11-04).
async function videoUrlFromDetail(tile) {
  const gridPath = location.pathname;
  tile.scrollIntoView({ block: "center", behavior: "smooth" });
  await humanSleep(400, 0.3);
  const r = tile.getBoundingClientRect();
  const click = await requestTrustedClick(r.x + r.width / 2, r.y + r.height / 2);
  if (!click?.ok) return null;
  try {
    return await waitFor(() => location.pathname.includes("/edit/")
      && [...document.querySelectorAll("video")].map((v) => videoTileSrc(v.currentSrc || v.src || "", null)).find(Boolean),
    15000, 500).catch(() => null);
  } finally {
    if (location.pathname !== gridPath) {
      history.back();
      await waitFor(() => location.pathname === gridPath && $$(SELECTORS.gridTile).length > 0, 10000, 300).catch(() => {});
      await humanSleep(800, 0.3);
    }
  }
}

// Espera hasta que predicate() devuelva un valor truthy o venza el timeout.
function waitFor(predicate, timeoutMs, intervalMs = 700) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      let val;
      try {
        val = predicate();
      } catch (e) {
        return reject(e);
      }
      if (val) return resolve(val);
      if (aborted) return reject(new Error(STOPPED));
      if (Date.now() - start >= timeoutMs) return reject(new Error("timeout"));
      setTimeout(tick, intervalMs);
    };
    tick();
  });
}

// --- Puente de mensajes con el background -----------------------------------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === MSG.PING) {
    sendResponse({ ok: true });
    return; // respuesta síncrona
  }
  if (msg.type === MSG.ABORT_GENERATION) {
    aborted = true;
    sendResponse({ ok: true });
    return;
  }
  if (msg.type === MSG.STORY_MEDIA) {
    if (!isAllowedMediaUrl(msg.url)) {
      sendResponse({ ok: false, error: "url-no-permitida" });
      return;
    }
    storyMedia(msg.url, !!msg.withFrame).then(sendResponse);
    return true; // respuesta asíncrona
  }
  if (msg.type === MSG.DIAGNOSE) {
    // Diagnóstico del estado del content script y la página
    const sig = composerSignals();
    const surf = findSettingsSurface();
    const diag = {
      url: location.href,
      readyState: document.readyState,
      hasPromptInput: !!$(SELECTORS.promptInput),
      hasSettingsButton: !!$(SELECTORS.settingsButton),
      hasGenerateButton: !!$(SELECTORS.generateButton),
      hasBatchContainer: !!$(SELECTORS.batchContainer),
      hasGridScroller: !!$(SELECTORS.gridScroller),
      agentModeChip: !!$(SELECTORS.agentModeChip),
      agentModeSwitch: !!$(SELECTORS.agentModeSwitch),
      agentPanelOpen: sig.panelVisible,
      composer: composerKindNow(),
      agentCentric: sig.agentCentric,
      settingsTriggerVisible: sig.triggerVisible,
      directCommandChip: activeDirectCommandLigature() || (sig.directChip ? "desconocido" : null),
      settingsPane: surf?.kind || null,
      blockingOverlays: blockingOverlays().length,
      settingsButtonText: $(SELECTORS.settingsButton)?.innerText || null,
      generateButtonDisabled: $(SELECTORS.generateButton)?.disabled,
      promptInputText: $(SELECTORS.promptInput)?.innerText?.slice(0, 100) || null,
      hookVersion: Number(document.documentElement?.getAttribute(PAGE_HOOK_ATTR)) || 0,
      selectorKeys: Object.keys(SELECTORS),
    };
    sendResponse({ ok: true, diag });
    return;
  }
  if (msg.type !== MSG.GENERATE) return;
  aborted = false;
  applyConfig(msg.config); // selectores/tiempos/marcadores de la config (defaults = los de siempre)
  console.log("[FlowForge] GENERATE recibido:", msg.prompt?.length ?? 0, "chars ·", msg.aspectRatio, "·", msg.model);
  generateOnce(msg.prompt, msg.maxTimeSec, {
    mode: msg.mode,
    aspectRatio: msg.aspectRatio,
    model: msg.model,
    videoModel: msg.videoModel,
    videoResolution: msg.videoResolution,
    videoDuration: msg.videoDuration,
    refs: msg.refs, // referencias (función 001)
    frame: msg.frame || null, // Foto→Vídeo (004)
    endFrame: msg.endFrame || null, // Historia: imagen final («Finalizar») de una escena de cambio
  })
    .then((imageData) => {
      console.log("[FlowForge] generación OK");
      sendResponse({ type: MSG.GENERATION_RESULT, ok: true, imageData });
    })
    .catch((err) => {
      console.error("[FlowForge] generación FALLÓ:", err.message);
      const error = generationErrorCode(err.message, aborted);
      if (error === "quota") sendResponse({ type: MSG.QUOTA_REACHED });
      else sendResponse({ type: MSG.GENERATION_RESULT, ok: false, error, diag: err.diag });
    });
  return true; // respuesta asíncrona
});

injectPageHook();
console.log("[FlowForge] flow-agent listo (listener registrado)");

// Para pruebas manuales desde la consola de Flow. Los motores de ajustes autogestionan el
// comando directo (prepareDirectFor) cuando se llaman directamente en la superficie agent-centric.
window.__flowAgent = {
  generateOnce, ensureGenerationSettings, ensureVideoSettings, storyMedia,
  prepareDirectFor, ensureAgentModeOff, openSettingsPane, closeSettingsStrict,
  composerKindNow, isDirectSurfaceNow,
};
