// Historia (006): ejecutor paso a paso. Hace UN paso (foto o vídeo de la escena actual) y se para
// a esperar al usuario (aprobar / otra foto / repetir vídeo…). Nunca reintenta solo.
// El service worker es el ÚNICO que escribe la historia (stories.update); el panel solo la lee y
// manda STORY_ACTION. Sin chrome.* aquí: todo lo del navegador llega inyectado en `deps`.
//
// `pauseAction` (código de error de Flow que necesita acción del usuario: actividad inusual, fuera
// de un proyecto, modo Agente…) se guarda en la PROPIA historia (story.pauseAction), no en el
// estado del lote; se borra al empezar otro paso o con cualquier acción del usuario.
import { MSG } from "./shared/messages.js";
import * as Q from "./shared/queue-model.js";
import { DAILY_LIMIT, FRAME_VIDEO_DAILY_LIMIT } from "./shared/personal-limits.js";
import { cmpVersion } from "./shared/version.js";
import { pageCannotReadMedia } from "./shared/flow-options.js";
import {
  parseScenes, validateStory, validateScene, interruptedMessage, videoInFolder, VIDEO_SAVED_NO_PREVIEW, newStory, isActive, nextStep, mediaKey, photoRequest, videoRequest, stepFailure, mediaBlocked, savedCopy, storyPauseText,
  beginPhoto, beginVideo, photoReady, approvePhoto, retryPhoto, editText, videoReady, approveVideo, retryVideo, backToPhoto,
  failStep, stopStory, recoverInterrupted, colorAnchorKey,
} from "./shared/story.js";

export const STORY_MSG = {
  batchRunning: "Hay un lote en marcha: espera o pulsa Stop.",
  alreadyActive: "Ya hay una historia en marcha.",
  stopping: "Espera unos segundos: la historia se está deteniendo.",
  stepRunning: "Espera a que termine el paso en marcha.",
  noLibrary: "Elige una biblioteca de referencias activa (con tu @avatar y tu @producto).",
  noTab: "Abre flow.google.com en una pestaña (dentro de un proyecto).",
  noScript: "Actualiza (F5) la pestaña de flow.google.com y vuelve a intentarlo.",
  flowQuota: "Límite/cuota de Flow alcanzado. Vuelve a intentarlo más tarde.",
  update: "Actualiza la extensión para seguir usándola.",
  maintenance: "Servicio en mantenimiento, vuelve en un rato.",
  emptyText: "El texto de la escena no puede estar vacío.",
};

const REDUCERS = { approvePhoto, retryPhoto, approveVideo, retryVideo, backToPhoto };

export function makeStoryRunner(deps) {
  const {
    stories, libraries, findFlowTab, ensureDebugger, detachDebugger, sendToTab, downloadImage, getState,
    isBatchRunning, reportFailure, freshConfig, getValidToken, reserveGeneration, reserveFrameGeneration, refundGeneration,
    broadcast, randomId, extVersion, toBlob = async (dataUrl) => (await fetch(dataUrl)).blob(),
    matchFrameColors = null,
    onUnusual = async () => {}, onSuccess = async () => {}, // 0.6.2: aviso de actividad inusual
    onRejected = async () => {}, // 0.6.4: aviso de rechazos por políticas (la historia ya se para sola)
    fetchViaDebugger = null, // 0.6.2: medios que la página no puede leer (googlevideo)
  } = deps;

  let busy = false; // un paso en marcha (cerrojo en memoria)
  let again = false; // llegó una acción mientras corría: volver a mirar nextStep
  let starting = false;
  let tabId = null; // pestaña del paso en curso (para Stop)

  const err = (error) => ({ ok: false, error });

  // Cambia la historia SOLO si sigue siendo la misma (id) y sigue activa.
  const updateIf = (id, fn) => stories.update((st) => (st && st.id === id && isActive(st) ? fn(st) : st));

  async function fail(id, message, pauseAction = null) {
    await updateIf(id, (st) => {
      const f = failStep(st, message);
      return f === st ? st : { ...f, pauseAction };
    });
  }

  async function libraryOf(id) {
    const data = await libraries.getData().catch(() => ({ libraries: [] }));
    return (data.libraries || []).find((l) => l.id === id) || null;
  }

  // Comprobaciones comunes antes de mandar algo a Flow. Devuelve {tab, eff} o un mensaje de error.
  async function prepare() {
    const eff = await freshConfig();
    if (eff?.status?.paused) return { error: eff.status.message || STORY_MSG.maintenance, eff };
    if (extVersion && eff?.config?.min_supported_version && cmpVersion(extVersion, eff.config.min_supported_version) < 0) {
      return { error: STORY_MSG.update, eff };
    }
    const found = await findFlowTab();
    if (found.tabId == null) return { error: found.reason === "no-tab" ? STORY_MSG.noTab : STORY_MSG.noScript, eff };
    tabId = found.tabId;
    try {
      await ensureDebugger(tabId);
    } catch (e) {
      const detail = e?.message || String(e);
      reportFailure("debugger-bloqueado", eff?.config_version, { paso: /different extension/i.test(detail) ? "otra-extension" : "debugger" });
      return { error: Q.debuggerFailureMessage(detail), eff };
    }
    return { tab: tabId, eff };
  }

  async function generate(tab, request, eff) {
    try {
      return await sendToTab(tab, { type: MSG.GENERATE, ...request, config: eff?.config });
    } catch {
      return { type: MSG.GENERATION_RESULT, ok: false, error: "sin-content-script" };
    }
  }

  // Respuesta fallida de GENERATE → fallo del paso (sin reintentar). true si se trató.
  async function handleGenerateFailure(id, resp, step, eff) {
    if (resp?.type === MSG.QUOTA_REACHED) {
      await fail(id, STORY_MSG.flowQuota);
      return true;
    }
    if (resp?.ok) {
      onSuccess(eff).catch(() => {}); // sin await
      return false;
    }
    if (resp?.error === Q.UNUSUAL_ACTIVITY) await onUnusual(eff).catch(() => {});
    const now = await stories.get();
    if (!now || now.id !== id || !isActive(now)) return true; // Stop: nada que avisar
    const code = resp?.error || "error";
    if (code === Q.REJECTED_BY_FLOW) await onRejected(eff).catch(() => {});
    const pauseMsg = Q.batchPauseMessage(code);
    const f = stepFailure(step, pauseMsg, { rejected: code === Q.REJECTED_BY_FLOW, code });
    reportFailure(code, eff?.config_version, { ...(resp?.diag || {}), paso: f.paso }); // sin await
    await fail(id, f.message, pauseMsg ? code : null);
    return true;
  }

  async function mediaFailure(id, step, error, eff, opts) {
    const f = stepFailure(step, null, opts);
    reportFailure("historia-media-fallo", eff?.config_version, { paso: f.paso, error });
    await fail(id, f.message);
  }

  // Última escena: el vídeo YA está en la carpeta pero no se pudo traer al panel. No hace falta
  // fotograma, así que no se bloquea: queda en revisión sin vista previa y el usuario decide
  // («Terminar» o «Repetir vídeo»). Si no está guardado, es un fallo normal del paso.
  async function lastVideoNotShown(id, error, eff, saved) {
    if (!saved) return mediaFailure(id, "video", error, eff, { videoSaved: false });
    reportFailure("historia-media-fallo", eff?.config_version, { paso: "historia-video-sin-vista", error });
    await updateIf(id, (st) => videoInFolder(st, VIDEO_SAVED_NO_PREVIEW + " Si está bien, pulsa «Terminar»."));
  }

  async function download(imageData, name, eff) {
    try {
      await downloadImage(imageData, await getState(), { name }, null);
      return true;
    } catch (e) {
      // La foto/vídeo ya está en el panel: un fallo de descarga no para la historia.
      console.error("[FlowForge] historia: descarga falló", e);
      reportFailure("Descarga falló", eff?.config_version, { paso: "historia-descarga", error: e?.message });
      return false;
    }
  }

  // «Mantener colores entre escenas»: acerca el color del fotograma al de la foto de la escena 1.
  // Si algo falla se usa el fotograma tal cual (como antes): nunca para la historia.
  async function fixFrameColors(s, frameBlob, eff) {
    const anchorKey = colorAnchorKey(s);
    if (!anchorKey || !matchFrameColors) return frameBlob;
    try {
      const anchor = await stories.getImage(anchorKey);
      if (!anchor?.blob) throw new Error("sin-foto-modelo");
      const out = await matchFrameColors(frameBlob, anchor.blob);
      if (!out?.size) throw new Error("color-vacio");
      return out;
    } catch (e) {
      reportFailure("historia-media-fallo", eff?.config_version, { paso: "historia-color", error: e?.message || String(e) });
      return frameBlob;
    }
  }

  async function askMedia(tab, url, withFrame) {
    try {
      const r = await sendToTab(tab, { type: MSG.STORY_MEDIA, url, withFrame });
      return r?.ok ? r : { ok: false, error: r?.error || "sin-respuesta" };
    } catch (e) {
      return { ok: false, error: e?.message || "sin-content-script" };
    }
  }

  // 0.6.2: si la página no puede leer el medio (Flow 20261030: /asb/ → googlevideo.com, CORS), el
  // depurador lo baja como data: URL y la página saca el fotograma de ahí.
  async function storyMedia(tab, url, withFrame) {
    // Enlace /asb/ (vídeo en googlevideo.com): directo al depurador, sin el intento que siempre falla.
    if (fetchViaDebugger && pageCannotReadMedia(url)) {
      try {
        return await askMedia(tab, await fetchViaDebugger(tab, url), withFrame);
      } catch (e) {
        // si el depurador falla, se prueba como antes por si la página sí pudiera leerlo
        const again = await askMedia(tab, url, withFrame);
        return again.ok ? again : { ok: false, error: `cdp:${e?.message || e} / ${again.error}` };
      }
    }
    const first = await askMedia(tab, url, withFrame);
    if (first.ok || !fetchViaDebugger || String(url).startsWith("data:")) return first;
    try {
      const second = await askMedia(tab, await fetchViaDebugger(tab, url), withFrame);
      return second.ok ? second : { ok: false, error: `${first.error} / cdp:${second.error}` };
    } catch (e) {
      return { ok: false, error: `${first.error} / cdp:${e?.message || e}` };
    }
  }

  const stillOn = async (id, i, phase) => {
    const s = await stories.get();
    return !!s && s.id === id && isActive(s) && s.current === i && s.scenes[i].phase === phase;
  };

  async function doPhoto(id, i) {
    const s = await updateIf(id, (st) => {
      const b = beginPhoto(st);
      return { ...b, pauseAction: null };
    });
    if (!s || s.id !== id || !isActive(s) || s.scenes[i]?.phase !== "photo") return;
    await broadcast();
    const sc = s.scenes[i];

    const { tab, eff, error } = await prepare();
    if (error) return fail(id, storyPauseText("photo", error));
    const lib = await libraryOf(s.libraryId);
    const { settings } = await getState();
    const { request, missing } = photoRequest(s, i, settings, lib);
    if (missing.length) return fail(id, `La referencia @${missing[0]} ya no está en tu biblioteca.`);
    // Cuota personal local: cada foto de Historia consume una de las 300 imágenes diarias.
    const token = await getValidToken();
    const gate = await reserveGeneration(token, DAILY_LIMIT);
    if (!gate?.allowed) return fail(id, `Has alcanzado las ${DAILY_LIMIT} imágenes diarias de la versión personal. Vuelve mañana.`);
    // Stop pulsado mientras se preparaba: devolver la reserva si no se envía a Flow.
    if (!(await stillOn(id, i, "photo"))) { await refundGeneration(token, gate.reservation_id); return; }

    const resp = await generate(tab, request, eff);
    if (await handleGenerateFailure(id, resp, "photo", eff)) { await refundGeneration(token, gate.reservation_id); return; }
    if (!(await stillOn(id, i, "photo"))) return;

    const imageData = resp.imageData || {};
    let dataUrl;
    if (imageData.kind === "base64") dataUrl = `data:${imageData.mime || "image/jpeg"};base64,${imageData.value}`;
    else {
      const m = await storyMedia(tab, imageData.value, false);
      if (!m.ok) return mediaFailure(id, "photo", m.error, eff);
      dataUrl = m.mediaDataUrl;
    }
    const key = mediaKey("photo", i, sc.photoAttempt);
    try {
      const blob = await toBlob(dataUrl);
      await stories.putImage(key, blob, blob.type || imageData.mime || "image/jpeg");
    } catch (e) {
      return mediaFailure(id, "photo", e?.message || "guardar-fallo", eff);
    }
    await download(imageData, `HISTORIA_E${i + 1}_FOTO`, eff);
    await updateIf(id, (st) => photoReady(st, key));
  }

  async function doVideo(id, i) {
    // Toma continua: la escena nueva («pending») pasa aquí a «video» con el último fotograma.
    const s = await updateIf(id, (st) => ({ ...beginVideo(st), pauseAction: null }));
    if (!s || s.id !== id || !isActive(s) || s.scenes[i]?.phase !== "video") return;
    await broadcast();
    const sc = s.scenes[i];

    const { tab, eff, error } = await prepare();
    if (error) return fail(id, storyPauseText("video", error));
    const { settings } = await getState();
    const token = await getValidToken();
    const gate = await reserveFrameGeneration(token, FRAME_VIDEO_DAILY_LIMIT);
    if (!gate?.allowed) return fail(id, `Has alcanzado los ${FRAME_VIDEO_DAILY_LIMIT} vídeos animados diarios de la versión personal. Vuelve mañana.`);
    if (!(await stillOn(id, i, "video"))) { await refundGeneration(token, gate.reservation_id); return; } // Stop: devolver reserva
    const resp = await generate(tab, videoRequest(s, i, settings), eff);
    if (await handleGenerateFailure(id, resp, "video", eff)) { await refundGeneration(token, gate.reservation_id); return; }
    if (!(await stillOn(id, i, "video"))) return;

    const imageData = resp.imageData || {};
    const withFrame = i < s.scenes.length - 1; // la última escena no necesita fotograma
    const step = withFrame ? "frame" : "video";
    const m = await storyMedia(tab, imageData.value, withFrame);
    // 403 de Google: la descarga de Chrome se cortará igual (SERVER_FORBIDDEN): no decir «se guardó».
    if (!m.ok && mediaBlocked(m.error)) return mediaFailure(id, step, m.error, eff, { blocked: true });
    // 0.6.4: a la carpeta va el vídeo YA bajado (no se pide dos veces a Google: a una cuenta le daba 403).
    const copy = m.ok ? savedCopy(m.mediaDataUrl, "video") : null;
    const saved = await download(copy || imageData, `HISTORIA_E${i + 1}`, eff);
    if (!m.ok && !withFrame) return lastVideoNotShown(id, m.error, eff, saved);
    if (!m.ok) return mediaFailure(id, step, m.error, eff, { videoSaved: saved });
    const videoKey = mediaKey("video", i, sc.videoAttempt);
    const frameKey = withFrame ? mediaKey("frame", i, sc.videoAttempt) : null;
    try {
      const vb = await toBlob(m.mediaDataUrl);
      await stories.putImage(videoKey, vb, vb.type || "video/mp4");
      if (withFrame) {
        if (!m.frameDataUrl) throw new Error("sin-fotograma");
        const fb = await fixFrameColors(s, await toBlob(m.frameDataUrl), eff);
        await stories.putImage(frameKey, fb, fb.type || "image/jpeg");
      }
    } catch (e) {
      if (!withFrame) return lastVideoNotShown(id, e?.message || "guardar-fallo", eff, saved);
      return mediaFailure(id, step, e?.message || "guardar-fallo", eff, { videoSaved: saved });
    }
    await updateIf(id, (st) => videoReady(st, videoKey, frameKey));
  }

  async function runNext() {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    try {
      do {
        again = false;
        for (;;) {
          const s = await stories.get();
          const step = nextStep(s);
          if (!step.kind) break;
          try {
            if (step.kind === "photo") await doPhoto(s.id, step.index);
            else await doVideo(s.id, step.index);
          } catch (e) {
            console.error("[FlowForge] historia: paso falló", e);
            await fail(s.id, stepFailure(step.kind).message);
          }
          await broadcast();
          // Cada paso acaba en una pantalla de revisión. Si no avanzó, se para (nunca se repite solo).
          const after = nextStep(await stories.get());
          if (after.kind === step.kind && after.index === step.index) {
            await fail(s.id, stepFailure(step.kind).message);
            break;
          }
        }
        await detachDebugger(); // sin franja amarilla mientras espera al usuario
      } while (again);
    } finally {
      busy = false;
      tabId = null;
    }
    await broadcast();
  }

  // runNext sin await (el paso tarda): un error fuera del try de cada paso no deja la historia «busy».
  function kick() {
    runNext().catch(async (e) => {
      console.error("[FlowForge] historia: ejecutor falló", e);
      try {
        const s = await stories.get();
        if (s && s.status === "busy" && !busy) await fail(s.id, interruptedMessage(s));
        await broadcast();
      } catch {}
    });
  }

  async function start(text, continuity, keepColors) {
    if (busy || starting) return err(STORY_MSG.stopping);
    starting = true;
    try {
      if (await isBatchRunning()) return err(STORY_MSG.batchRunning);
      if (isActive(await stories.get())) return err(STORY_MSG.alreadyActive);
      const eff = await freshConfig();
      if (eff?.status?.paused) return err(eff.status.message || STORY_MSG.maintenance);

      const lib = await libraries.getActive().catch(() => null);
      if (!lib) return err(STORY_MSG.noLibrary);
      const scenes = parseScenes(text);
      const story = { ...newStory({ id: randomId(), scenes, libraryId: lib.id, continuity, keepColors }), pauseAction: null };
      const v = validateStory(scenes, lib, story.continuity);
      if (!v.ok) return err(v.error);

      if (await isBatchRunning()) return err(STORY_MSG.batchRunning); // arrancó mientras se preparaba la historia
      await stories.clear(); // una sola historia: fuera la anterior y sus imágenes (lo descargado queda)
      await stories.update(() => story);
    } finally {
      starting = false;
    }
    await broadcast();
    kick(); // el panel ve el avance por STATE_UPDATED
    return { ok: true };
  }

  async function act(action, payload = {}) {
    if (action === "clear") {
      const s = await stories.get();
      if (busy || starting || s?.status === "busy") return err(STORY_MSG.stepRunning);
      await stories.clear();
      await broadcast();
      return { ok: true };
    }
    if (action === "stop") {
      await stories.update((st) => (st ? stopStory(st) : st));
      if (busy && tabId != null) sendToTab(tabId, { type: MSG.ABORT_GENERATION }).catch(() => {});
      await broadcast();
      return { ok: true };
    }
    let next;
    if (action === "editText") {
      const text = String(payload.text ?? "").trim();
      if (!text) return err(STORY_MSG.emptyText);
      const s = await stories.get();
      if (!isActive(s)) return { ok: true };
      const idx = Number(payload.index);
      // Solo la escena editada: las ya hechas no deben bloquear (p. ej. una @ que se borró luego).
      const v = validateScene(text, idx, await libraryOf(s.libraryId), s.continuity, idx === 0 ? text : s.scenes[0].text);
      if (!v.ok) return err(v.error);
      next = (st) => editText(st, idx, text);
    } else if (REDUCERS[action]) {
      next = REDUCERS[action];
    } else {
      return err("Acción desconocida.");
    }
    const s = await stories.update((st) => {
      if (!st) return st;
      const r = next(st);
      return r === st ? st : { ...r, pauseAction: null };
    });
    await broadcast();
    if (nextStep(s).kind) kick();
    return { ok: true };
  }

  // Al arrancar el service worker: lo que estaba «en marcha» se cortó (el cerrojo en memoria se perdió).
  // Se encola con UNA sola update al arrancar, antes que cualquier STORY_ACTION que despertó al worker.
  function recover() {
    return stories.update((st) => recoverInterrupted(st)).catch(() => null);
  }

  // El lote no puede arrancar con una historia activa, arrancando o con un paso aún en marcha (p. ej. tras Stop).
  async function blocksBatch() {
    return starting || busy || isActive(await stories.get());
  }

  return { start, act, recover, blocksBatch, state: () => stories.get(), isActive: async () => isActive(await stories.get()) };
}
