// Service worker: orquesta la cola, coordina con el content script y descarga.
import { makeStore } from "./shared/storage.js";
import { MSG } from "./shared/messages.js";
import * as Q from "./shared/queue-model.js";
import { buildFilename, todayStr, nextIndex, existingDownloadPaths, normalizeFolder } from "./shared/download-naming.js";
import { getValidToken } from "./shared/local-identity.js";
import { reserveGeneration, refundGeneration, reserveFrameGeneration, utcDay, serverErrorMessage } from "./shared/local-quota.js";
import { DAILY_LIMIT } from "./shared/personal-limits.js";
import { generationRequest, isAllowedMediaUrl, isFlowTabUrl, orderFlowTabs } from "./shared/flow-options.js";
import { freshConfig } from "./shared/config-store.js";
import { cmpVersion } from "./shared/version.js";
import { pacingDelayMs, restDelayMs, countStreak } from "./shared/pacing.js";
import { makeLibraryStore, makeIdbImageStore } from "./shared/library-store.js";
import { autoTagQueue, refsForGeneration, resolveRefs, refsSourceText } from "./shared/references.js";
import { newQueueItems, instructionSnapshot, loadInstructions } from "./shared/instructions.js";
import { makeFrameStore } from "./shared/frame-store.js";
import { makeStoryStore } from "./shared/story-store.js";
import { newFrameItems, FRAME_VIDEO_DAILY_LIMIT, frameQuotaPauseMessage } from "./shared/frames.js";
import { makeStoryRunner } from "./story-runner.js";
import { matchFrameColors } from "./shared/color-match.js";
import { BRAKE_KEY, brakeWaits, recordUnusual, recordSuccess, markIgnored, brakePhase } from "./shared/flow-brake.js";
import { REJECT_KEY, recordRejection, rejectionLevel, rejectionPauses, rejectionPauseText } from "./shared/flow-rejections.js";
// Anti-detection: comportamiento humano realista
import {
  humanClick, humanHover, humanMouseMove, addJitter,
  startSessionKeepAlive, antiFingerprintScript, HUMAN_DEFAULTS,
  humanType, generateSessionProfile, applyProfile, setSessionMultipliers
} from "./shared/anti-detection.js";

const VERSION = chrome.runtime.getManifest().version;
console.log("[FlowForge] service worker iniciado, v" + VERSION);

// Límites y valores válidos de los ajustes que llegan del panel. Sin esta validación
// una configuración corrupta (texto vacío, NaN, negativos) rompía el bucle o el Stop.
const SETTINGS_LIMITS = {
  maxTimePerGeneration: [30, 3600],
  maxTimeVideo: [30, 3600],
  maxRetries: [0, 10],
  delayBetween: [1, 300],
  batchSize: [1, 50],
  batchPauseSec: [1, 300],
};
const SETTINGS_ENUMS = {
  mode: ["image", "video"],
  aspectRatio: ["16:9", "4:3", "1:1", "3:4", "9:16"],
  videoAspectRatio: ["16:9", "9:16"],
  videoResolution: ["360p", "720p"],
};
const SETTINGS_TEXT = { downloadFolder: 120, model: 80, videoModel: 80, videoDuration: 20, compoundSeparator: 20 };

function sanitizeSettings(patch) {
  const out = {};
  if (!patch || typeof patch !== "object") return out;
  for (const [key, value] of Object.entries(patch)) {
    if (SETTINGS_LIMITS[key]) {
      const n = Number(value);
      if (!Number.isFinite(n)) continue;
      out[key] = Math.min(SETTINGS_LIMITS[key][1], Math.max(SETTINGS_LIMITS[key][0], n));
    } else if (SETTINGS_ENUMS[key]) {
      if (SETTINGS_ENUMS[key].includes(value)) out[key] = value;
    } else if (SETTINGS_TEXT[key]) {
      if (typeof value !== "string") continue;
      const clean = key === "downloadFolder"
        ? value.replace(/[<>:"|?*\u0000-\u001f]/g, " ").trim().slice(0, SETTINGS_TEXT[key])
        : value.slice(0, SETTINGS_TEXT[key]);
      if (clean) out[key] = clean;
    } else if (key === "runInBackground" || key === "compoundPrompts") {
      if (typeof value === "boolean") out[key] = value;
    }
  }
  return out;
}

// Perfil de comportamiento humano único por sesión (consistencia)
const sessionProfile = generateSessionProfile();
const profileMultipliers = applyProfile(sessionProfile);
console.log("[FlowForge] Perfil de sesión generado:", {
  baseSpeed: sessionProfile.baseSpeed.toFixed(2),
  motorPrecision: sessionProfile.motorPrecision.toFixed(2),
  deliberateness: sessionProfile.deliberateness.toFixed(2),
  fidgetiness: sessionProfile.fidgetiness.toFixed(2)
});

// Aplicar multiplicadores al módulo anti-detection compartido
setSessionMultipliers(profileMultipliers);

const store = makeStore(chrome.storage.local);
// Bibliotecas de referencias (función 001): el panel las edita; el background solo las lee.
const libraries = makeLibraryStore(chrome.storage.local, makeIdbImageStore());
// Foto→Vídeo (004): borrador e imágenes en su propia base IndexedDB.
const frames = makeFrameStore(chrome.storage.local, makeIdbImageStore("fa-frames"));
// Historia (006): estado e imágenes (último fotograma de cada vídeo) en su propia base IndexedDB.
const stories = makeStoryStore(chrome.storage.local, makeIdbImageStore("fa-story"));
// Ejecutor de la historia: un paso cada vez y se para a esperar al usuario. Es el ÚNICO que escribe
// la historia. Lo de Chrome se le inyecta (las funciones de abajo se elevan; looping/store se leen al usarse).
const storyRunner = makeStoryRunner({
  stories, libraries, findFlowTab, ensureDebugger, detachDebugger, downloadImage, reportFailure, broadcast,
  getValidToken, reserveGeneration, reserveFrameGeneration, refundGeneration,
  sendToTab: (tabId, msg) => chrome.tabs.sendMessage(tabId, msg),
  getState: () => store.getState(),
  isBatchRunning: async () => looping || (await store.getState()).isRunning,
  freshConfig: () => freshConfig(chrome.storage.local),
  randomId: () => crypto.randomUUID(),
  extVersion: chrome.runtime.getManifest().version,
  matchFrameColors,
  fetchViaDebugger, // 0.6.2: vídeos /asb/ (googlevideo) que la página no puede leer
  onUnusual: (eff) => brakeOnUnusual(eff),
  onSuccess: (eff) => brakeOnSuccess(eff),
  onRejected: (eff) => rejectionOnRecord(eff), // 0.6.4: aviso de rechazos por políticas
});
// Al arrancar el service worker: lo que estaba «en marcha» se cortó (se encola antes que cualquier mensaje).
storyRunner.recover();
// Borra las imágenes de Foto→Vídeo que ya no usa ningún ítem pendiente/en error ni el borrador.
async function cleanupFrameImages() {
  try {
    // La cola se lee DESPUÉS del borrador (dentro de cleanupOrphans): ADD_FRAME_ITEMS añade a la cola antes
    // de vaciar el borrador, así una imagen recién pasada a la cola nunca queda fuera de los dos.
    await frames.cleanupOrphans(async () => {
      const st = await store.getState();
      return new Set(st.queue.filter((i) => Q.hasFrame(i) && i.status !== "done").map((i) => i.frame.imageKey));
    });
  } catch {}
}

// Edición personal: toda la configuración y los contadores se guardan localmente.
freshConfig(chrome.storage.local).catch(() => {});
// Diagnósticos exclusivamente locales: no se transmiten a ningún servidor.
async function reportFailure() {}

// --- Aviso de actividad inusual (0.6.2, «freno suave») ------------------------
// Solo el service worker escribe faFlowBrake; el panel lo lee de chrome.storage y lo pinta.
// Las escrituras van en fila (un aviso y un éxito casi a la vez no se pisan).
let brakeChain = Promise.resolve();
function brakeUpdate(fn) {
  const run = brakeChain.then(async () => {
    const cur = (await chrome.storage.local.get(BRAKE_KEY))[BRAKE_KEY] ?? null;
    const next = await fn(cur);
    if (next) await chrome.storage.local.set({ [BRAKE_KEY]: next });
    return next;
  });
  brakeChain = run.catch(() => {});
  return run;
}

async function syncBrakeBadge() {
  try {
    const st = (await chrome.storage.local.get(BRAKE_KEY))[BRAKE_KEY] ?? null;
    const waiting = brakePhase(st, Date.now())?.phase === "wait";
    await chrome.action.setBadgeText({ text: waiting ? "!" : "" });
    if (waiting) await chrome.action.setBadgeBackgroundColor({ color: "#E8710A" });
  } catch {}
}

async function brakeOnUnusual(eff) {
  try {
    const next = await brakeUpdate((cur) => recordUnusual(cur, Date.now(), brakeWaits(eff?.config), { afterIgnore: !!cur?.ignored }));
    reportFailure("freno-aviso", eff?.config_version, { nivel: next.hits, tras_ignorar: next.afterIgnore }); // sin await
    chrome.alarms.create("fa-brake", { when: next.until + 1000 });
  } catch {}
  await syncBrakeBadge();
}

async function brakeOnSuccess(eff) {
  try {
    const next = await brakeUpdate((cur) => recordSuccess(cur, Date.now()));
    if (next) {
      reportFailure("freno-recuperado", eff?.config_version, { nivel: next.hits, minutos: (next.recoveredAt - next.lastAt) / 60000 });
      await syncBrakeBadge();
    }
  } catch {}
}

chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === "fa-brake") syncBrakeBadge();
});

// --- Aviso de rechazos por políticas (0.6.4) ----------------------------------
// Cuenta los prompts que Google rechaza en el día (faFlowRejections; el panel pinta el aviso).
// Devuelve { count, pause }: pause = el lote debe pararse (5, 8, 11… rechazos).
let rejectChain = Promise.resolve();
function rejectionOnRecord(eff, { batch = false } = {}) {
  const run = rejectChain.then(async () => {
    const cur = (await chrome.storage.local.get(REJECT_KEY))[REJECT_KEY] ?? null;
    const now = Date.now();
    const next = recordRejection(cur, now);
    await chrome.storage.local.set({ [REJECT_KEY]: next });
    const pause = batch && rejectionPauses(next.count);
    const lvl = rejectionLevel(next, now);
    // Telemetría al aparecer cada nivel y en cada pausa (no en cada rechazo).
    if (lvl && (next.count === 3 || next.count === 5 || pause)) {
      reportFailure("aviso-rechazos", eff?.config_version, { nivel: lvl.level, rechazos: next.count, pausa_lote: pause });
    }
    return { count: next.count, pause };
  });
  rejectChain = run.catch(() => {});
  return run.catch(() => ({ count: 0, pause: false }));
}
syncBrakeBadge(); // al arrancar el worker (p. ej. tras reiniciar Chrome)

// Abrir el panel lateral al pulsar el icono de la extensión.
chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

// Nombres pendientes para onDeterminingFilename, en orden de solicitud. Una cola
// evita que dos descargas simultáneas (lote + historia + reintento) se pisen el nombre.
const pendingDownloadNames = [];
function queueDownloadName(filename, meta = null) {
  if (filename) pendingDownloadNames.push({ filename, at: Date.now(), meta });
}

// Registro DURADERO de descargas iniciadas por la extensión. Antes vivía solo en memoria:
// si el service worker se suspendía, una descarga cancelada quedaba como «hecha». Ahora se
// guarda en chrome.storage.local y se reconcilia al arrancar el worker.
const DOWNLOAD_REGISTRY_KEY = "faDownloadRegistry";
const downloadRegistry = new Map(); // downloadId -> { itemId, story, filename, url, media, attempts, startedAt }
const downloadNames = new Map(); // downloadId -> filename (para onDeterminingFilename)
let registryReady = null;
let registryChain = Promise.resolve();

function loadDownloadRegistry() {
  if (!registryReady) {
    registryReady = chrome.storage.local.get(DOWNLOAD_REGISTRY_KEY)
      .then((row) => {
        const saved = row?.[DOWNLOAD_REGISTRY_KEY];
        if (saved && typeof saved === "object") {
          for (const [rawId, entry] of Object.entries(saved)) {
            const id = Number(rawId);
            if (!Number.isFinite(id) || !entry || typeof entry !== "object") continue;
            // No pisar una entrada creada mientras se leía el almacenamiento.
            if (!downloadRegistry.has(id)) downloadRegistry.set(id, entry);
            if (typeof entry.filename === "string") downloadNames.set(id, entry.filename);
          }
        }
        return downloadRegistry;
      })
      .catch(() => downloadRegistry);
  }
  return registryReady;
}

function persistDownloadRegistry() {
  const run = registryChain.then(async () => {
    const data = {};
    for (const [id, entry] of downloadRegistry) data[id] = entry;
    await chrome.storage.local.set({ [DOWNLOAD_REGISTRY_KEY]: data });
  });
  registryChain = run.catch(() => {});
  return run;
}

async function setDownloadEntry(id, entry) {
  await loadDownloadRegistry();
  const prev = downloadRegistry.get(id) || {};
  const next = { ...prev, ...entry, attempts: prev.attempts ?? entry.attempts ?? 0 };
  downloadRegistry.set(id, next);
  if (typeof next.filename === "string") downloadNames.set(id, next.filename);
  await persistDownloadRegistry();
  return next;
}

async function deleteDownloadEntry(id) {
  await loadDownloadRegistry();
  downloadRegistry.delete(id);
  downloadNames.delete(id);
  await persistDownloadRegistry();
}

// ¿La descarga ya terminó antes de que pudiéramos registrarla? (data: URLs pequeñas).
async function settleIfAlreadyDone(id, entry) {
  const [d] = await chrome.downloads.search({ id }).catch(() => []);
  if (!d) return;
  if (d.state === "complete") await finishDownload(id);
  else if (d.state === "interrupted") await failDownload(id, d.error || "interrumpida");
}

async function finishDownload(id) {
  const entry = downloadRegistry.get(id);
  if (!entry) { downloadNames.delete(id); return; } // descarga ajena a la extensión
  await deleteDownloadEntry(id);
  if (!entry.itemId) return; // Historia: el runner ya guardó su propio estado
  await store.update((st) => ({
    queue: Q.markDone(st.queue, entry.itemId, "descargada", entry.media),
  }));
  await broadcast();
}

async function failDownload(id, error) {
  const entry = downloadRegistry.get(id);
  if (!entry) { downloadNames.delete(id); return; }
  if (await retryDownload(id, entry, error)) return;
  await deleteDownloadEntry(id);
  if (!entry.itemId) return;
  reportFailure("Descarga falló", null, { paso: "interrumpida", error }); // sin await
  await store.update((st) => ({
    lastError: Q.downloadInterruptedText(error),
    queue: Q.markDownloadFailed(st.queue, entry.itemId),
  }));
  await broadcast();
}

// 0.6.3: un corte pasajero de red se reintenta solo (Q.downloadRetryAction). true = reintentado.
async function retryDownload(id, entry, error) {
  const [d] = await chrome.downloads.search({ id }).catch(() => []);
  const action = Q.downloadRetryAction({ error, attempts: entry.attempts, canResume: !!d?.canResume });
  if (action === "fail") return false;
  const next = { ...entry, attempts: entry.attempts + 1 };
  await new Promise((r) => setTimeout(r, 1500 * next.attempts));
  try {
    if (action === "resume") {
      await setDownloadEntry(id, next);
      await chrome.downloads.resume(id);
    } else {
      queueDownloadName(entry.filename, next);
      const newId = await chrome.downloads.download({
        url: entry.url,
        filename: entry.filename,
        conflictAction: "uniquify",
      });
      await deleteDownloadEntry(id);
      await setDownloadEntry(newId, next);
      await settleIfAlreadyDone(newId, next);
    }
    console.warn("[FlowForge] descarga reintentada (" + action + ", intento " + next.attempts + "):", error);
    return true;
  } catch (e) {
    console.error("[FlowForge] reintento de descarga falló:", e);
    return false;
  }
}

chrome.downloads.onDeterminingFilename.addListener((item, suggest) => {
  const now = Date.now();
  while (pendingDownloadNames.length && now - pendingDownloadNames[0].at > 15000) pendingDownloadNames.shift();
  const known = downloadNames.get(item.id);
  const pending = known ? null : pendingDownloadNames.shift();
  if (pending?.filename) {
    downloadNames.set(item.id, pending.filename);
    // Registrar ya con el id: si la descarga termina al instante, onChanged la reconoce.
    if (pending.meta?.itemId || pending.meta?.story) {
      downloadRegistry.set(item.id, {
        itemId: pending.meta.itemId || null,
        story: !!pending.meta.story,
        filename: pending.filename,
        url: pending.meta.url || "",
        media: pending.meta.media || "image",
        attempts: pending.meta.attempts || 0,
        startedAt: Date.now(),
      });
      persistDownloadRegistry();
    }
  }
  const filename = known || pending?.filename;
  if (filename) suggest({ filename, conflictAction: "uniquify" });
  else suggest();
});

chrome.downloads?.onChanged.addListener((delta) => {
  void (async () => {
    await loadDownloadRegistry();
    if (delta.state?.current === "complete") {
      await finishDownload(delta.id);
      return;
    }
    if (delta.error?.current) {
      console.error("[FlowForge] descarga interrumpida:", delta.error.current);
      await failDownload(delta.id, delta.error.current);
    }
  })().catch((e) => console.error("[FlowForge] onChanged de descarga:", e));
});

// Al arrancar (o tras suspender el worker), poner al día las descargas que quedaron a medias.
async function reconcileDownloads() {
  await loadDownloadRegistry();
  for (const [id, entry] of [...downloadRegistry]) {
    const [d] = await chrome.downloads.search({ id }).catch(() => []);
    if (!d) await failDownload(id, "desaparecida");
    else if (d.state === "complete") await finishDownload(id);
    else if (d.state === "interrupted") await failDownload(id, d.error || "interrumpida");
  }
}
reconcileDownloads().catch((e) => console.warn("[FlowForge] no se pudo reconciliar descargas:", e));


// --- Clic de confianza vía chrome.debugger ----------------------------------
// Flow exige un evento trusted (isTrusted) para generar; un content script solo
// puede emitir eventos sintéticos, que Flow ignora. Adjuntamos el depurador a la
// pestaña de Flow y disparamos un clic real con CDP (Input.dispatchMouseEvent).
// Se mantiene adjunto durante el lote (una sola franja amarilla) y se suelta al
// parar/terminar. Las coordenadas son CSS px (viewport), como getBoundingClientRect.
let attachedTabId = null;

chrome.debugger?.onDetach.addListener((source) => {
  if (source.tabId !== attachedTabId) return;
  attachedTabId = null;
  stopSessionKeepAlive();
});

async function ensureDebugger(tabId) {
  if (attachedTabId === tabId) return;
  if (attachedTabId != null) {
    try { await chrome.debugger.detach({ tabId: attachedTabId }); } catch {}
    attachedTabId = null;
  }
  await chrome.debugger.attach({ tabId }, "1.3");
  attachedTabId = tabId;
  // Que Flow se comporte como si su página tuviera el foco aunque el usuario esté en el panel
  // lateral (sin esto, el selector @ de referencias no se abre: visto en telemetría 2026-10-05).
  await chrome.debugger.sendCommand({ tabId }, "Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
  // Inyectar script anti-fingerprinting
  await chrome.debugger.sendCommand({ tabId }, "Page.addScriptToEvaluateOnNewDocument", {
    source: antiFingerprintScript
  }).catch(() => {});
  // Iniciar keep-alive de sesión
  if (!sessionKeepAliveCleanup) {
    sessionKeepAliveCleanup = startSessionKeepAlive(tabId, (method, params) =>
      chrome.debugger.sendCommand({ tabId }, method, params)
    );
  }
}

// Cleanup del keep-alive
let sessionKeepAliveCleanup = null;

function stopSessionKeepAlive() {
  if (sessionKeepAliveCleanup) {
    sessionKeepAliveCleanup.stop();
    sessionKeepAliveCleanup = null;
  }
}

// Escritura de confianza: inserta el texto en el elemento con el foco, como un teclado REAL.
async function trustedText(tabId, text) {
  await ensureDebugger(tabId);
  const send = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
  // Usar el nuevo humanType con perfil de sesión aplicado
  await humanType(tabId, text, send, {
    wpm: Math.round(sessionProfile.typingStyle.wpm * profileMultipliers.delayMult),
    typoRate: sessionProfile.typingStyle.typoRate,
    burstiness: sessionProfile.typingStyle.burstiness
  });
}

// 0.8.26: teclas de confianza para el compositor agent-centric. Allowlist cerrada: «/» abre
// flow-direct-command-menu y «Escape» cierra el menú/panel de ajustes. Nada más se acepta.
const TRUSTED_KEY_DEFS = {
  "/": {
    down: {
      type: "keyDown", key: "/", code: "Slash", text: "/", unmodifiedText: "/",
      windowsVirtualKeyCode: 191, nativeVirtualKeyCode: 191,
    },
    up: { type: "keyUp", key: "/", code: "Slash", windowsVirtualKeyCode: 191, nativeVirtualKeyCode: 191 },
  },
  Escape: {
    down: { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
    up: { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 },
  },
};
async function trustedKey(tabId, key) {
  const def = TRUSTED_KEY_DEFS[key];
  if (!def) throw new Error("tecla-no-permitida");
  await ensureDebugger(tabId);
  const send = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
  await send("Input.dispatchKeyEvent", def.down);
  await new Promise((r) => setTimeout(r, 50));
  await send("Input.dispatchKeyEvent", def.up);
}

// 0.6.2: Flow 20261030 sirve el vídeo como /asb/ → googlevideo.com y la página no puede leerlo (CORS).
// El depurador (ya en uso para los clics) lo carga como la propia página, sin pedir permisos nuevos.
// Devuelve una data: URL (vídeos de pocos MB).
// 0.6.4 (cliente Lower Priority, 2026-11-03): a su cuenta Google le niega el vídeo entero (403) a la descarga de
// Chrome y a Network.loadNetworkResource, pero el reproductor de la página sí lo carga. Aquí se pone un <video>
// invisible en la página y el depurador copia su respuesta (Fetch, etapa de respuesta).
async function fetchViaPlayer(tabId, url, timeoutMs = 45000) {
  await ensureDebugger(tabId);
  const send = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
  const tag = "fa-player-" + Date.now();
  // 0.6.3.6: la cadena se sigue por la cabecera Location (/asb/ → googlevideo → otro googlevideo); el networkId
  // no servía (prueba 2026-11-03: player-timeout). Así no se toman los vídeos que Flow cargue a la vez.
  const noHash = (u) => String(u).split("#")[0];
  const expected = new Set([noHash(url)]);
  let seen = 0, matched = 0;
  let listener;
  let timer = null; // se limpia siempre en el finally: si algo falla antes de await captured, no debe quedar vivo
  const captured = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`player-timeout v${seen}/${matched}`)), timeoutMs);
    listener = async (source, method, p) => {
      if (source.tabId !== tabId || method !== "Fetch.requestPaused") return;
      const cont = () => send("Fetch.continueRequest", { requestId: p.requestId }).catch(() => {});
      seen++;
      if (!expected.has(noHash(p.request.url))) return cont(); // otro vídeo/imagen de la página
      matched++;
      const st = p.responseStatusCode;
      const h = Object.fromEntries((p.responseHeaders || []).map((x) => [x.name.toLowerCase(), x.value]));
      if (st >= 300 && st < 400) {
        if (h.location) expected.add(noHash(new URL(h.location, p.request.url).href));
        return cont();
      }
      if (st !== 200 && st !== 206) { clearTimeout(timer); reject(new Error("player-" + st)); return cont(); }
      try {
        const range = /bytes (\d+)-(\d+)\/(\d+)/.exec(h["content-range"] || "");
        if (range && (+range[1] !== 0 || +range[2] + 1 !== +range[3])) throw new Error("player-parcial");
        const { body, base64Encoded } = await send("Fetch.getResponseBody", { requestId: p.requestId });
        if (!base64Encoded || !body) throw new Error("player-vacio");
        clearTimeout(timer);
        resolve(`data:${String(h["content-type"] || "video/mp4").split(";")[0]};base64,${body}`);
      } catch (e) {
        clearTimeout(timer);
        reject(e);
      } finally {
        cont();
      }
    };
  });
  chrome.debugger.onEvent.addListener(listener);
  captured.catch(() => {}); // evita un rechazo sin manejar si algo falla antes de await captured
  try {
    // Sin caché: la comprobación del formato 22 ya pidió este enlace y una respuesta de caché no pasa por Fetch.
    await send("Network.enable").catch(() => {});
    await send("Network.setCacheDisabled", { cacheDisabled: true }).catch(() => {});
    await send("Fetch.enable", { patterns: [
      { urlPattern: "*flow.google.com/asb/*", requestStage: "Response" },
      { urlPattern: "*googlevideo.com/videoplayback*", requestStage: "Response" },
    ] });
    await send("Runtime.evaluate", { expression: `(() => { const v = document.createElement("video");
      v.id = ${JSON.stringify(tag)}; v.muted = true; v.preload = "auto";
      v.style.cssText = "position:fixed;left:-9999px;top:0;width:10px;opacity:0;pointer-events:none";
      v.src = ${JSON.stringify(url)}; document.body.appendChild(v); v.load(); })()` });
    return await captured;
  } finally {
    clearTimeout(timer);
    chrome.debugger.onEvent.removeListener(listener);
    await send("Fetch.disable").catch(() => {});
    await send("Network.setCacheDisabled", { cacheDisabled: false }).catch(() => {});
    await send("Network.disable").catch(() => {});
    await send("Runtime.evaluate", { expression: `document.getElementById(${JSON.stringify(tag)})?.remove()` }).catch(() => {});
  }
}

// Vídeo /asb/: primero como el reproductor de la página (funciona en todas las cuentas vistas); si falla,
// la descarga directa del depurador de siempre. El error dice los dos motivos (telemetría).
async function fetchViaDebugger(tabId, url) {
  let playerError = null;
  // El reproductor solo intercepta /asb/ → googlevideo; un enlace firmado de flow-content (sacado de la
  // vista de detalle, 0.6.3.11) va directo, sin esperar 45 s a un reproductor que nunca lo vería.
  if (!/\/asb\//.test(String(url))) return fetchDirectViaDebugger(tabId, url);
  try {
    return await fetchViaPlayer(tabId, url);
  } catch (e) {
    playerError = e?.message || String(e);
    console.warn("[FlowForge] vídeo vía reproductor falló:", playerError);
  }
  try {
    return await fetchDirectViaDebugger(tabId, url);
  } catch (e) {
    throw new Error(`${e?.message || e} (${playerError})`);
  }
}

async function fetchDirectViaDebugger(tabId, url) {
  await ensureDebugger(tabId);
  const send = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
  const { frameTree } = await send("Page.getFrameTree");
  const { resource } = await send("Network.loadNetworkResource", {
    frameId: frameTree.frame.id, url, options: { disableCache: false, includeCredentials: true },
  });
  if (!resource?.success || !resource.stream) throw new Error("cdp-" + (resource?.httpStatusCode || resource?.netErrorName || "fallo"));
  const parts = [];
  try {
    for (;;) {
      const r = await send("IO.read", { handle: resource.stream, size: 1 << 20 });
      if (r.data) parts.push(r.base64Encoded ? Uint8Array.from(atob(r.data), (c) => c.charCodeAt(0)) : new TextEncoder().encode(r.data));
      if (r.eof) break;
    }
  } finally {
    await send("IO.close", { handle: resource.stream }).catch(() => {});
  }
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { bytes.set(p, off); off += p.length; }
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const type = String(resource.headers?.["content-type"] || resource.headers?.["Content-Type"] || "video/mp4").split(";")[0];
  return `data:${type};base64,${btoa(bin)}`;
}

async function detachDebugger() {
  if (attachedTabId == null) return;
  try { await chrome.debugger.detach({ tabId: attachedTabId }); } catch {}
  attachedTabId = null;
  stopSessionKeepAlive();
}

// Posición actual simulada del ratón (persiste entre clicks para movimiento natural)
let lastMousePos = { x: 400, y: 300 };

async function trustedClick(tabId, x, y) {
  await ensureDebugger(tabId);
  const send = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
  // Añadir jitter a las coordenadas objetivo
  const target = addJitter(x, y, 3);
  // Click humano completo con movimiento de Bézier
  lastMousePos = await humanClick(tabId, target, send, lastMousePos);
}

// "Hover" de confianza: movimiento humano + pausa de lectura
async function trustedHover(tabId, x, y) {
  await ensureDebugger(tabId);
  const send = (method, params) => chrome.debugger.sendCommand({ tabId }, method, params);
  const target = addJitter(x, y, 2);
  lastMousePos = await humanHover(tabId, target, send, lastMousePos);
}

async function broadcast() {
  const state = await store.getState();
  const story = await stories.get().catch(() => null); // Historia (006): viaja junto al estado del lote
  chrome.runtime.sendMessage({ type: MSG.STATE_UPDATED, state, story }).catch(() => {});
}

// Acciones del lote que no pueden arrancar mientras hay una historia activa (aunque espere aprobación).
const BATCH_STARTERS = new Set([MSG.START, MSG.RESUME, MSG.ADD_FRAME_ITEMS, MSG.RETRY_ERRORS, MSG.EDIT_FRAME_ITEM]);
const STORY_ACTIVE_ERROR = "Hay una historia en marcha: termínala o pulsa «Detener la historia».";

// --- Mensajes desde la UI ----------------------------------------------------
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Clic de confianza pedido por el content script (viene de la pestaña de Flow).
  if (msg.type === MSG.TRUSTED_CLICK || msg.type === MSG.TRUSTED_HOVER || msg.type === MSG.TRUSTED_TEXT || msg.type === MSG.TRUSTED_KEY) {
    // Seguridad: chrome.debugger es muy potente; solo se obedece a una pestaña de Flow.
    if (!sender.tab || !isFlowTabUrl(sender.tab.url)) {
      sendResponse({ ok: false, error: "origen-no-permitido" });
      return;
    }
    (async () => {
      try {
        if (msg.type === MSG.TRUSTED_CLICK) await trustedClick(sender.tab.id, msg.x, msg.y);
        else if (msg.type === MSG.TRUSTED_TEXT) await trustedText(sender.tab.id, msg.text);
        else if (msg.type === MSG.TRUSTED_KEY) await trustedKey(sender.tab.id, msg.key);
        else await trustedHover(sender.tab.id, msg.x, msg.y);
        sendResponse({ ok: true });
      } catch (e) {
        sendResponse({ ok: false, error: e?.message || String(e) });
      }
    })();
    return true; // respuesta asíncrona
  }

  // Imagen de referencia para subirla a Flow (función 001): solo para la pestaña de Flow.
  if (msg.type === MSG.GET_REF_IMAGE) {
    if (!sender.tab || !isFlowTabUrl(sender.tab.url)) {
      sendResponse({ ok: false, error: "origen-no-permitido" });
      return;
    }
    (async () => {
      const rec = await (msg.source === "story" ? stories : msg.source === "frames" ? frames : libraries).getImage(msg.imageKey);
      if (!rec?.blob) {
        sendResponse({ ok: false, error: Q.REF_MISSING });
        return;
      }
      const buf = new Uint8Array(await rec.blob.arrayBuffer());
      let bin = "";
      for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      sendResponse({ ok: true, dataUrl: `data:${rec.mime || "image/webp"};base64,${btoa(bin)}` });
    })().catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
    return true; // respuesta asíncrona
  }

  // Historia (006).
  if (msg.type === MSG.STORY_START || msg.type === MSG.STORY_ACTION || msg.type === MSG.STORY_GET) {
    (async () => {
      if (msg.type === MSG.STORY_GET) return { ok: true, story: await storyRunner.state() };
      if (msg.type === MSG.STORY_START) return storyRunner.start(msg.text, msg.continuity, msg.keepColors);
      return storyRunner.act(msg.action, { index: msg.index, text: msg.text });
    })()
      .then(sendResponse)
      .catch((e) => sendResponse({ ok: false, error: e?.message || String(e) }));
    return true; // respuesta asíncrona
  }

  // Notificación de que el content script está listo (viene del loader.js tras import dinámico)
  if (msg.type === "CONTENT_SCRIPT_READY") {
    console.log("[FlowForge] Content script listo en tab", sender.tab?.id);
    sendResponse({ ok: true });
    return;
  }

  (async () => {
    if (BATCH_STARTERS.has(msg.type) && (await storyRunner.blocksBatch().catch(() => false))) {
      sendResponse({ ok: false, error: STORY_ACTIVE_ERROR });
      return;
    }
    const s = await store.getState();
    switch (msg.type) {
      case MSG.GET_STATE:
        sendResponse(s);
        return;
      case MSG.ADD_PROMPTS: {
        const media = s.settings.mode === "video" ? "video" : "image"; // modo activo al añadir
        // Auto-Tag al añadir (001) sobre escena + instrucciones del lote (002); copia por ítem.
        const active = await libraries.getActive().catch(() => null); // imagen y vídeo (función 003)
        const instr = instructionSnapshot(await loadInstructions(chrome.storage.local));
        const rawText = typeof msg.text === "string" ? msg.text : String(msg.text ?? "");

        let items;
        if (s.settings.compoundPrompts && media === "image") {
          // Modo compuesto: separa el texto en prompts individuales y los procesa uno a uno.
          const configured = String(s.settings.compoundSeparator ?? "").replace(/\\n/g, "\n");
          const separator = configured || "\n\n";
          const parts = rawText.split(separator).map((p) => p.trim()).filter(Boolean);

          const makeItems = (texts) => texts.map((part) => {
            const item = Q.createItem(part, media);
            item.instr = instr ? structuredClone(instr) : null;
            if (active) {
              const { refs, missingTags } = resolveRefs(refsSourceText(item), active);
              item.refs = refs;
              item.missingTags = missingTags;
              item.refsLibraryId = active.id;
              item.refsManual = false;
            }
            return item;
          });

          if (parts.length > 1) {
            items = makeItems(parts);
          } else {
            // Fallback: si no hay separador, separar por líneas no vacías.
            const lines = rawText.split("\n").map((l) => l.trim()).filter(Boolean);
            items = lines.length > 1 ? makeItems(lines) : newQueueItems(rawText, media, instr, active);
          }
        } else {
          items = newQueueItems(rawText, media, instr, active);
        }

        await store.update((st) => ({ queue: [...st.queue, ...items] })); // sobre la cola actual (lote en marcha)
        break;
      }
      case MSG.ADD_FRAME_ITEMS: {
        // Foto→Vídeo (004): las parejas del borrador pasan a la cola única y el lote arranca.
        const draft = await frames.getDraft();
        let items;
        try { items = newFrameItems(draft.images, draft.prompts); }
        catch (e) { sendResponse({ ok: false, error: e.message }); return; }
        await store.update((st) => ({ queue: [...st.queue, ...items] })); // primero a la cola…
        await frames.takeDraft(); // …luego se vacía el borrador (ver cleanupFrameImages)
        if (!(await store.getState()).isRunning) {
          await store.update((st) => Q.startPatch(st, looping));
          batchTabId = null;
          runLoop();
        }
        break;
      }
      case MSG.EDIT_FRAME_ITEM: {
        // Guardar y reintentar: si el lote estaba parado, arranca solo (sin pulsar Iniciar).
        let started = false;
        await store.update((st) => {
          const p = Q.editPatch(st, looping, msg.itemId, { prompt: msg.prompt, name: msg.name, frame: msg.frame || undefined });
          started = p.isRunning === true;
          return p;
        });
        await cleanupFrameImages();
        if (started) {
          batchTabId = null;
          runLoop();
        }
        break;
      }
      case MSG.REMOVE_ITEM:
        await store.update((st) => ({ queue: st.currentId === msg.itemId ? st.queue : Q.removeItem(st.queue, msg.itemId) }));
        await cleanupFrameImages();
        break;
      case MSG.CLEANUP_FRAMES:
        await cleanupFrameImages();
        break;
      case MSG.AUTO_TAG: {
        const active = await libraries.getActive().catch(() => null);
        let summary;
        await store.update((st) => {
          const r = autoTagQueue(st.queue, active, { overwriteManual: !!msg.overwriteManual });
          summary = r.summary;
          return { queue: r.queue };
        });
        await broadcast();
        sendResponse({ ok: true, summary });
        return;
      }
      case MSG.SET_ITEM_REFS:
        await store.update((st) => ({ queue: Q.setItemRefs(st.queue, msg.itemId, Array.isArray(msg.refs) ? msg.refs : []) }));
        break;
      case MSG.CLEAR_QUEUE:
        // Vaciar la cola también detiene la generación en curso (antes seguía gastando cuota).
        stopRequested = true;
        await store.setState({ queue: [], currentId: null, isRunning: false });
        if (batchTabId != null) chrome.tabs.sendMessage(batchTabId, { type: MSG.ABORT_GENERATION }).catch(() => {});
        await detachDebugger();
        await cleanupFrameImages();
        break;
      case MSG.RETRY_ERRORS: {
        // Reencola los fallidos y, si el lote estaba parado, lo arranca (antes había que pulsar Iniciar).
        let started = false;
        await store.update((st) => {
          const p = Q.retryPatch(st, looping);
          started = p.isRunning === true;
          return p;
        });
        if (started) {
          batchTabId = null;
          runLoop();
        }
        break;
      }
      case MSG.UPDATE_SETTINGS: {
        const clean = sanitizeSettings(msg.settings);
        if (Object.keys(clean).length) await store.update((st) => ({ settings: { ...st.settings, ...clean } }));
        // La UI (modo Imagen/Vídeo, contadores) se actualiza al recibir el estado nuevo.
        await broadcast();
        break;
      }
      case MSG.DIAGNOSE: {
        // Diagnóstico del estado de la extensión y la pestaña de Flow
        console.log("[FlowForge] DIAGNOSE solicitado");
        const tabs = await chrome.tabs.query({ url: "https://flow.google.com/*" });
        const diag = {
          version: chrome.runtime.getManifest().version,
          flowTabs: tabs.length,
          tabsInfo: tabs.map(t => ({ id: t.id, url: t.url, active: t.active, windowId: t.windowId })),
          batchTabId,
          attachedDebuggerTab: attachedTabId,
          isRunning: (await store.getState()).isRunning,
          queueLength: (await store.getState()).queue?.length,
        };
        // Probar ping en cada pestaña
        for (const t of tabs) {
          diag[`ping_${t.id}`] = await pingTab(t.id);
        }
        // Preguntar al content script: la pestaña del lote en marcha o, si no hay lote,
        // la primera pestaña de Flow que respondió al ping (mismo orden que findFlowTab).
        // Antes solo se consultaba con lote en marcha y el panel decía «NO CONECTADO»
        // aunque el ping hubiera ido bien.
        let csTabId = batchTabId;
        if (csTabId == null) {
          const focused = await chrome.windows.getLastFocused().catch(() => null);
          const ordered = orderFlowTabs(tabs, focused?.id ?? null, null);
          csTabId = ordered.find((t) => diag[`ping_${t.id}`])?.id ?? null;
        }
        if (csTabId != null) {
          diag.contentScriptTabId = csTabId;
          try {
            const csDiag = await chrome.tabs.sendMessage(csTabId, { type: MSG.DIAGNOSE });
            if (csDiag?.ok) diag.contentScript = csDiag.diag;
            else diag.contentScriptError = "sin respuesta";
          } catch (e) {
            diag.contentScriptError = e?.message || String(e);
          }
        }
        sendResponse({ ok: true, diag });
        return;
      }
      case MSG.START:
      case MSG.RESUME: {
        if (looping) { sendResponse({ ok: true }); return; } // ya hay un lote vivo: no reiniciar
        console.log("[FlowForge] Iniciar/Reanudar pulsado", { type: msg.type, queueLen: s.queue?.length, isRunning: s.isRunning });
        stopRequested = false;
        await store.update((st) => Q.startPatch(st, looping)); // sin avisos viejos, cupo de refs re-consultado, sin colgados
        batchTabId = null; // cada Iniciar elige la pestaña de la ventana en uso
        runLoop().catch((e) => {
          console.error("[FlowForge] runLoop falló:", e);
          store.setState({ isRunning: false, lastError: "Error interno: " + (e?.message || String(e)) }).catch(() => {});
          broadcast().catch(() => {});
        });
        break;
      }
      case MSG.BRAKE_IGNORED: {
        // 0.6.2: «Reintentar igualmente» antes del tiempo recomendado (la orden la manda el panel aparte).
        const now = Date.now();
        const st = await brakeUpdate((cur) => markIgnored(cur, now)).catch(() => null);
        if (st?.hits) reportFailure("freno-ignorado", null, { nivel: st.hits, minutos: (now - st.lastAt) / 60000 });
        sendResponse({ ok: true });
        return;
      }
      case MSG.STOP:
        // El prompt en curso vuelve a "en cola" al momento (antes seguía "generando" en el panel).
        stopRequested = true;
        await store.update((st) => ({ isRunning: false, currentId: null, queue: Q.releaseRunning(st.queue) }));
        // Cortar también el prompt en curso (antes se esperaba a que terminara o agotara el tiempo).
        if (batchTabId != null) chrome.tabs.sendMessage(batchTabId, { type: MSG.ABORT_GENERATION }).catch(() => {});
        await detachDebugger(); // soltar el depurador al parar (quita la franja)
        break;
    }
    await broadcast();
    sendResponse({ ok: true }); // responder siempre para cerrar el canal limpiamente
  })();
  return true; // respuesta asíncrona
});

// --- Localizar la pestaña de Flow -------------------------------------------
// No basta con tabs[0]: puede haber varias pestañas de Flow (alguna vieja sin
// content script). Hacemos ping y usamos la primera que responda, priorizando
// la pestaña activa.
async function pingTab(tabId) {
  try {
    const r = await chrome.tabs.sendMessage(tabId, { type: MSG.PING });
    return !!r?.ok;
  } catch (e) {
    console.log("[FlowForge] pingTab falló:", e?.message || e);
    return false;
  }
}

// Las pestañas de Flow abiertas ANTES de instalar/recargar/actualizar la extensión
// no tienen content script vivo (Chrome solo lo inyecta al cargar la página), y el
// usuario tenía que hacer F5. Lo inyectamos nosotros y esperamos a que responda.
// (page-hook lleva un guard con versión: no se duplica, pero sí se reemplaza si es más viejo.)
async function injectContentScript(tabId) {
  console.log("[FlowForge] Inyectando content script en tab", tabId);
  try {
    // Limpiar el guard del loader: tras recargar la extensión, el content script
    // antiguo queda huérfano y este permite que el nuevo se registre sin F5.
    await chrome.scripting.executeScript({
      target: { tabId },
      func: () => { try { delete window.__flowForgeLoaderState; } catch { /* contexto antiguo */ } },
    });
    await chrome.scripting.executeScript({ target: { tabId }, files: ["content/loader.js"] });
  } catch (e) {
    console.error("[FlowForge] Error inyectando content script:", e);
    return false;
  }
  // Esperar a que el content script cargue completamente (import dinámico + registro listener)
  // El loader.js hace import() de flow-agent.js que puede tardar >500ms en redes lentas
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const pingResult = await pingTab(tabId);
    if (pingResult) {
      console.log("[FlowForge] Content script respondió al ping en intento", i + 1);
      return true;
    }
    if (i % 5 === 0) {
      console.log("[FlowForge] Esperando content script... intento", i + 1, "/ 40");
    }
  }
  // Último intento: diagnosticar por qué no responde
  console.warn("[FlowForge] Content script no respondió tras inyección. Diagnosticando...");
  try {
    const diag = await chrome.tabs.sendMessage(tabId, { type: MSG.DIAGNOSE });
    console.log("[FlowForge] Diagnóstico de pestaña:", diag);
  } catch (e) {
    console.error("[FlowForge] Error en diagnóstico:", e?.message || e);
  }
  return false;
}

// Pestaña de Flow con la que va el lote en marcha (se elige al empezar y se mantiene).
let batchTabId = null;

async function findFlowTab() {
  const tabs = await chrome.tabs.query({ url: "https://flow.google.com/*" });
  console.log("[FlowForge] findFlowTab - pestañas encontradas:", tabs.length);
  if (!tabs.length) return { tabId: null, reason: "no-tab" };
  // La ventana en uso es la del panel lateral (donde el usuario pulsó Iniciar).
  const focused = await chrome.windows.getLastFocused().catch(() => null);
  const ordered = orderFlowTabs(tabs, focused?.id ?? null, batchTabId);
  for (const t of ordered) {
    console.log("[FlowForge] Probando pestaña:", t.id, t.url, t.active);
    if (await pingTab(t.id)) return { tabId: (batchTabId = t.id), reason: "ok" };
  }
  console.log("[FlowForge] Ninguna pestaña respondió al ping, inyectando content script...");
  for (const t of ordered) {
    if (await injectContentScript(t.id)) return { tabId: (batchTabId = t.id), reason: "ok" };
  }
  // Si llegamos aquí, la inyección falló en todas las pestañas
  // Diagnosticar la primera pestaña para dar mejor error
  const firstTab = ordered[0];
  if (firstTab) {
    try {
      const diag = await chrome.tabs.sendMessage(firstTab.id, { type: MSG.DIAGNOSE });
      console.log("[FlowForge] Diagnóstico final:", diag);
      if (diag?.ok && diag.diag) {
        const d = diag.diag;
        if (!d.hasPromptInput && !d.hasSettingsButton) {
          return { tabId: null, reason: "not-in-project" };
        }
      }
    } catch (e) {
      console.log("[FlowForge] No se pudo diagnosticar:", e?.message);
    }
  }
  return { tabId: null, reason: "no-content-script" };
}

// --- Bucle de procesamiento --------------------------------------------------
let looping = false;
let stopRequested = false;

// Espera interrumpible: el Stop no espera a que terminen las pausas largas (pacing / lote).
async function sleepUnlessStopped(ms) {
  const end = Date.now() + Math.max(0, ms);
  while (Date.now() < end) {
    if (stopRequested) return false;
    await new Promise((r) => setTimeout(r, Math.min(250, Math.max(0, end - Date.now()))));
  }
  return !stopRequested;
}

// Descanso del lote: el panel muestra «Descansando… sigue en m:ss» (restUntil). Se corta al pulsar Stop.
async function restFor(ms) {
  const until = Date.now() + ms;
  await store.setState({ restUntil: until });
  await broadcast();
  while (Date.now() < until && (await store.getState()).isRunning) {
    await new Promise((r) => setTimeout(r, 1000));
  }
  await store.setState({ restUntil: null });
  await broadcast();
}

async function refundReservation(reservationId) {
  if (!reservationId) return; // no hay reserva local que devolver
  try {
    const t = await getValidToken();
    if (t && (await refundGeneration(t, reservationId))) {
      const { freeRemaining } = await store.getState();
      if (freeRemaining != null) await store.setState({ freeRemaining: freeRemaining + 1 });
    }
  } catch {}
}

async function runLoop() {
  if (looping) return;
  looping = true;
  stopRequested = false;
  let refFailStreak = 0; // fallos seguidos al adjuntar referencias en Flow
  let generated = 0; // generaciones enviadas a Flow en este lote (descanso y telemetría de actividad inusual)
  console.log("[FlowForge] runLoop INICIADO");
  try {
    // Verificar cola vacía al inicio
    const initialState = await store.getState();
    if (!initialState.queue?.length) {
      console.log("[FlowForge] Cola vacía al iniciar runLoop");
      await store.setState({
        isRunning: false,
        lastError: "La cola está vacía. Añade prompts con 'Añadir a la cola' antes de pulsar Iniciar.",
      });
      await broadcast();
      return;
    }
    while (true) {
      const s = await store.getState();
      console.log("[FlowForge] runLoop iteración - isRunning:", s.isRunning, "queue:", s.queue?.length);
      if (!s.isRunning) break;

      // Cupo de referencias agotado hoy: se saltan los prompts con referencias (siguen en cola).
      const item = Q.nextPending(s.queue);
      if (!item) {
        console.log("[FlowForge] No hay items pendientes, terminando lote");
        await store.setState({
          isRunning: false,
          lastError: s.lastError || "",
        });
        break;
      }

      console.log("[FlowForge] Procesando item:", item.id, item.media, "· prompt", item.prompt?.length ?? 0, "chars");

      // Configuración local incluida en la extensión; no depende de un servicio remoto.
      const eff = await freshConfig(chrome.storage.local);
      if (eff.status.paused) {
        await store.setState({ isRunning: false, lastError: eff.status.message || "Servicio en mantenimiento, vuelve en un rato." });
        break;
      }
      if (cmpVersion(chrome.runtime.getManifest().version, eff.config.min_supported_version) < 0) {
        await store.setState({ isRunning: false, lastError: "Actualiza la extensión para seguir usándola." });
        break;
      }

      const { tabId, reason } = await findFlowTab();
      if (tabId == null) {
        const msg =
          reason === "no-tab"
            ? "Abre flow.google.com en una pestaña (dentro de un proyecto)."
            : reason === "not-in-project"
              ? "La pestaña de Flow no está dentro de un proyecto. Abre un proyecto en Flow y vuelve a iniciar."
              : "No se pudo conectar con Flow. Actualiza (F5) la pestaña de flow.google.com y vuelve a iniciar.";
        await store.setState({ isRunning: false, lastError: msg });
        break;
      }

      console.log("[FlowForge] Pestaña Flow encontrada:", tabId, "reason:", reason);

      // Adjuntar el depurador ANTES de generar: así la franja amarilla ya está
      // presente cuando el content script calcula las coordenadas del botón (la
      // franja desplaza la página; adjuntarla después descuadraría el clic).
      try {
        await ensureDebugger(tabId);
      } catch (e) {
        const detail = e?.message || String(e);
        reportFailure("debugger-bloqueado", eff.config_version, { paso: /different extension/i.test(detail) ? "otra-extension" : "debugger" }); // sin await
        await store.setState({ isRunning: false, lastError: Q.debuggerFailureMessage(detail) });
        break;
      }

      // Control local de uso: reservar 1 generación antes de cada ítem.
      const token = await getValidToken(); // Identidad local fija; no hay inicio de sesión.
      const isVideo = item.media === "video"; // cada ítem se genera en el modo con que se añadió
      let gate = { reservation_id: null };
      if (Q.hasFrame(item) || isVideo) {
        // Todos los vídeos generados por la extensión comparten el cupo personal de 20/día.
        try { gate = await reserveFrameGeneration(token, FRAME_VIDEO_DAILY_LIMIT); }
        catch (e) { await store.setState({ isRunning: false, lastError: serverErrorMessage("No se pudo verificar tu cuota", e) }); break; }
        if (!gate?.allowed) {
          await store.setState({ isRunning: false, frameRemaining: 0, frameQuotaDay: utcDay(), lastError: frameQuotaPauseMessage() });
          await broadcast();
          break;
        }
        await store.setState({ frameRemaining: gate.remaining, frameQuotaDay: utcDay() });
      } else {
        try { gate = await reserveGeneration(token, DAILY_LIMIT); }
        catch (e) { await store.setState({ isRunning: false, lastError: serverErrorMessage("No se pudo verificar tu cuota", e) }); break; }
        if (!gate?.allowed) {
          // Pausar la cola al alcanzar el límite personal de imágenes.
          await store.setState({ isRunning: false, freeRemaining: 0, quotaDay: utcDay(), lastError: "" });
          await broadcast();
          break;
        }
        await store.setState({ freeRemaining: gate.remaining, quotaDay: utcDay() });
      }

      // Referencias (función 001): resolver contra la biblioteca del ítem y reservar su cupo diario.
      let refs = [];
      if (Q.hasRefs(item) && !Q.hasFrame(item)) { // Foto→Vídeo no usa referencias (no gastar su cupo)
        const data = await libraries.getData().catch(() => ({ libraries: [] }));
        const lib = data.libraries.find((l) => l.id === item.refsLibraryId) || null;
        const { refs: found, missing } = refsForGeneration(item, lib);
        if (missing.length) {
          // La imagen ya no existe (borrada): este prompt no se genera; el lote sigue.
          await refundReservation(gate.reservation_id);
          await store.update((st) => ({ queue: Q.registerFailure(st.queue, item.id, 0, `${Q.REF_MISSING}:${missing[0]}`) }));
          await broadcast();
          continue;
        }
        refs = found;
      }

      // Cola RELEÍDA: desde que se leyó `s` pasaron varias esperas (pestaña, depurador,
      // cuota) y el usuario pudo añadir o vaciar prompts; usar `s.queue` los borraría.
      const cur = await store.getState();
      if (!cur.queue.some((i) => i.id === item.id)) {
        await refundReservation(gate.reservation_id); // lo vaciaron mientras tanto: no cobrar
        continue;
      }
      await store.update((st) => ({ queue: Q.markRunning(st.queue, item.id), currentId: item.id, starting: false }));
      await broadcast();

      let resp;
      try {
        // Modo del ítem y formato válido para ese modo (vídeo: solo 16:9 / 9:16).
        generated++;
        await store.update((st) => ({ streak: countStreak(st.streak, Date.now()) })); // racha entre lotes (descanso)
        const genReq = generationRequest(item, s.settings, refs);
        console.log("[FlowForge] Enviando GENERATE:", { itemId: item.id, promptLen: genReq.prompt.length });
        resp = await chrome.tabs.sendMessage(tabId, { type: MSG.GENERATE, ...genReq, config: eff.config });
        console.log("[FlowForge] Respuesta GENERATE:", resp?.type, resp?.ok, resp?.error);
      } catch (e) {
        console.error("[FlowForge] Error enviando GENERATE:", e);
        resp = { type: MSG.GENERATION_RESULT, ok: false, error: "sin-content-script" };
      }

      // Si no se generó imagen, devolver las reservas para no gastar cuota del día.
      if (!resp?.ok) {
        await refundReservation(gate.reservation_id);
      }

      const s2 = await store.getState();

      if (resp?.type === MSG.QUOTA_REACHED) {
        await store.update((st) => ({
          isRunning: false,
          currentId: null,
          queue: Q.registerFailure(st.queue, item.id, st.settings.maxRetries, "cuota"),
          lastError: "Límite/cuota de Flow alcanzado. Cola en pausa.",
        }));
        await broadcast();
        break;
      }

      // El usuario pulsó Stop a mitad del prompt: vuelve a la cola sin gastar intento ni avisar.
      if (resp?.error === Q.STOPPED) {
        await store.update((st) => ({ isRunning: false, currentId: null, queue: Q.requeueWithoutAttempt(st.queue, item.id) }));
        await broadcast();
        break;
      }

      const pauseMsg = Q.batchPauseMessage(resp?.error);
      if (pauseMsg) {
        // Problema de Flow, no del prompt (actividad inusual, fuera de un proyecto, modo Agente):
        // seguir o reintentar no sirve. La reserva de cuota ya se devolvió arriba (!resp.ok) y el
        // ítem vuelve a la cola sin gastar intento.
        // Actividad inusual: con qué ritmo frenó Google (para ajustar pausas con datos reales).
        const diag = resp.error === Q.UNUSUAL_ACTIVITY
          ? { ...(resp.diag || {}), modelo: item.media === "video" ? s2.settings.videoModel : s2.settings.model, pausa: Number(s2.settings.delayBetween), generaciones: generated, racha: s2.streak?.count }
          : resp.diag;
        if (s2.isRunning) reportFailure(resp.error, eff.config_version, diag); // sin await
        if (resp.error === Q.UNUSUAL_ACTIVITY) await brakeOnUnusual(eff); // 0.6.2: aviso naranja y «!»
        await store.update((st) => ({
          isRunning: false,
          currentId: null,
          queue: Q.requeueWithoutAttempt(st.queue, item.id),
          lastError: pauseMsg,
          pauseAction: resp.error, // el panel lo muestra como banner «Acción necesaria» (destacado)
        }));
        await broadcast();
        break;
      }

      if (resp?.ok) {
        refFailStreak = 0;
        brakeOnSuccess(eff); // 0.6.2: «Flow vuelve a funcionar» (sin await)
        try {
          await downloadImage(resp.imageData, s2, item);
          // finishDownload (onChanged) marcará el ítem como hecho al completarse. Así una
          // descarga interrumpida ya no queda como «HECHA» aunque el worker se suspenda.
          if (Q.hasFrame(item)) cleanupFrameImages(); // la imagen ya no hace falta (sin await)
        } catch (e) {
          console.error("[FlowForge] descarga FALLÓ:", e);
          // Telemetría remota desactivada en modo personal.
          await store.update((st) => ({
            queue: Q.markDownloadFailed(Q.markDone(st.queue, item.id, "generada", resp.imageData?.media), item.id),
            lastError: "Descarga falló: " + (e?.message || String(e)),
          }));
        }
      } else {
        const retries = Q.retriesFor(item, resp?.error, s2.settings.maxRetries);
        const failed = (q) => Q.registerFailure(q, item.id, retries, resp?.error || "error");
        const queueAfter = failed(s2.queue); // solo para saber el estado final del ítem (aviso)
        // Un aviso por prompt fallado del todo (no uno por reintento), y no si el usuario paró.
        const statusAfter = queueAfter.find((i) => i.id === item.id)?.status;
        // Telemetría remota desactivada en modo personal.
        // 3 fallos seguidos al adjuntar referencias = problema general de Flow: pausar el lote.
        refFailStreak = /^ref-(subida|mencion)-fallo/.test(String(resp?.error || "")) ? refFailStreak + 1 : 0;
        // 0.6.4: rechazos por políticas del día; a los 5 (8, 11…) se pausa el lote para proteger la cuenta.
        if (resp?.error === Q.REJECTED_BY_FLOW) {
          const rej = await rejectionOnRecord(eff, { batch: true });
          if (rej.pause) {
            await store.update((st) => ({
              queue: failed(st.queue), isRunning: false, currentId: null,
              lastError: rejectionPauseText(rej.count),
            }));
            await broadcast();
            break;
          }
        }
        if (refFailStreak >= 3) {
          await store.update((st) => ({
            queue: failed(st.queue), isRunning: false, currentId: null,
            lastError: "No se pudieron adjuntar las referencias en Google Flow 3 veces seguidas. Lote en pausa: recarga Flow (F5) y pulsa Iniciar.",
          }));
          await broadcast();
          break;
        }
        await store.update((st) => ({ queue: failed(st.queue) }));
      }
      await store.setState({ currentId: null });
      await broadcast();

      // batchSize: cada N items, pausa extra (además de la pausa normal)
      const batchSize = s2.settings.batchSize ?? 1;
      const batchPauseSec = s2.settings.batchPauseSec ?? 5;
      if (batchSize > 1 && generated % batchSize === 0) {
        console.log("[FlowForge] batchSize alcanzado (" + generated + "), pausa extra " + batchPauseSec + "s");
        if (!(await sleepUnlessStopped(batchPauseSec * 1000))) break;
      }

      // Nano Banana Pro (solo imágenes) lleva más pausa; los vídeos usan la normal.
      const pacingModel = item.media === "video" ? "" : s2.settings.model;
      if (!(await sleepUnlessStopped(pacingDelayMs(s2.settings.delayBetween, Math.random(), pacingModel)))) break;
      // Descanso automático cada 20 generaciones SEGUIDAS, aunque sean de varios lotes (las rachas largas
      // activan el freno de Google). Si el usuario ya paró 2 min por su cuenta, la racha vuelve a empezar. Stop lo corta.
      const rest = restDelayMs((await store.getState()).streak?.count);
      if (rest) await restFor(rest);
    }
  } finally {
    looping = false;
    await detachDebugger(); // soltar el depurador al terminar el lote
    await broadcast();
  }
}

// --- Descarga ----------------------------------------------------------------
function extFromMime(mime) {
  if (!mime) return "webp";
  if (mime.includes("png")) return "png";
  if (mime.includes("jpeg") || mime.includes("jpg")) return "jpg";
  if (mime.includes("webp")) return "webp";
  return "img";
}

// La URL fresca (flow-content.google/image) sirve JPEG; la del listado (/asb) sirve WebP.
function extFromUrl(url) {
  if (typeof url === "string" && url.includes("flow-content.google/image")) return "jpg";
  if (typeof url === "string" && url.includes("/asb/")) return /=s0$/.test(url) ? "jpg" : "webp"; // =s0 = JPEG original
  return "webp";
}

// Número del siguiente archivo automático según los archivos que HAY de verdad en la
// carpeta del día (si el usuario la vacía, vuelve a 001; si quedan 001..005, sigue en 006).
// Chrome no vigila los borrados: la primera búsqueda le hace comprobar qué archivos siguen
// en el disco y la segunda ya trae ese dato. Si falla, se numera por la cola como antes.
async function nextDownloadIndex(state, media) {
  const folder = normalizeFolder(state.settings.downloadFolder);
  try {
    await chrome.downloads.search({ query: [folder], limit: 0 });
    await new Promise((r) => setTimeout(r, 400));
    const items = await chrome.downloads.search({ query: [folder], limit: 0 });
    return nextIndex(existingDownloadPaths(items), folder, todayStr(), media);
  } catch {
    return Q.countDone(state.queue, media) + 1;
  }
}

async function downloadImage(imageData, state, item) {
  const media = imageData.media || "image";
  // El índice se calcula SIEMPRE desde los archivos que hay en la carpeta del día:
  // así dos lotes seguidos o una reanudación no repiten 001, 002…
  const index = await nextDownloadIndex(state, media);
  const ext =
    media === "video" ? "mp4" : imageData.kind === "base64" ? extFromMime(imageData.mime) : extFromUrl(imageData.value);
  const filename = buildFilename(state.settings.downloadFolder, todayStr(), index, item, ext, media, null);
  const url =
    imageData.kind === "base64"
      ? `data:${imageData.mime};base64,${imageData.value}`
      : imageData.value;
  // Seguridad: segunda barrera justo antes de descargar (solo https de Google/Flow o data: de medio).
  if (!isAllowedMediaUrl(url)) throw new Error("enlace no permitido");
  console.log("[FlowForge] descargando", filename, "· tipo", imageData.kind, "· url len", url.length);
  // Imponer el nombre vía onDeterminingFilename (Chrome ignora el `filename` de
  // download() para data:/http de imágenes). La cola se consume al usarse.
  const meta = { itemId: item?.id || null, story: !item?.id, filename, url, media, attempts: 0 };
  queueDownloadName(filename, meta);
  const downloadId = await chrome.downloads.download({ url, filename, conflictAction: "uniquify" });
  // El ítem NO se marca «hecho» hasta que Chrome confirma la descarga (finishDownload).
  await setDownloadEntry(downloadId, { ...meta, startedAt: Date.now() });
  await settleIfAlreadyDone(downloadId, meta);
  return { downloadId, filename, url };
}
