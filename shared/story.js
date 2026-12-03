// Historia con producto (función 006): lógica pura. Por escena: foto → el usuario aprueba → vídeo →
// el usuario aprueba → el último fotograma alimenta la foto de la escena siguiente.
// Sin chrome.* ni DOM. Los reductores NUNCA mutan y devuelven el MISMO objeto si la acción no
// corresponde a la fase actual (protege el doble clic).
//
// Convención de estado: status "busy" = hay trabajo en curso (lo pone beginPhoto, approvePhoto,
// retryPhoto, retryVideo y editText al rehacer); "waiting" = espera al usuario (fotos/vídeos listos,
// fallos, o escena nueva aún sin empezar). nextStep informa del trabajo pendiente según la fase
// ("pending"/"photo" → foto, "video" → vídeo).
import { findTags, resolveRefs, refsForGeneration } from "./references.js";
import { coerceVideoRatio } from "./flow-options.js";
import { errorText, MODEL_UNAVAILABLE, DURATION_NOT_APPLIED } from "./queue-model.js";

export const MAX_STORY_SCENES = 10;
// La foto se genera y el usuario la aprueba antes del vídeo: si Flow ignorase alguna referencia se ve ahí.
export const MAX_MENTIONS_PER_PHOTO = 5;
export const MINUTES_PER_SCENE = 3;

// Cómo empiezan las escenas 2, 3…: "video" = toma continua (el vídeo arranca del último fotograma
// exacto, sin foto); "photo" = foto nueva con el producto que el usuario aprueba (como en la 0.6.0).
export const CONTINUITY = { VIDEO: "video", PHOTO: "photo" };

// @ de `text` que no estaban en `firstText` (la escena 1).
export function newTags(firstText, text) {
  const first = new Set(findTags(firstText));
  return findTags(text).filter((t) => !first.has(t));
}

// Cambio de lugar/hora (toma continua): la escena menciona una @ que NO estaba en la escena 1
// (@playaatardecer…). Se hace una foto final que el usuario aprueba y el vídeo va del último
// fotograma («Iniciar») a esa foto («Finalizar»): transición sin corte (probado en vivo 2026-10-28).
export function isChangeScene(s, i) {
  return !!s && s.continuity === CONTINUITY.VIDEO && i > 0 && !!s.scenes?.[i] &&
    newTags(s.scenes[0].text, s.scenes[i].text).length > 0;
}

// Escena i (0-based) en toma continua (sin foto). Las historias guardadas sin el campo son de antes: con foto.
export function isContinuous(s, i) {
  return !!s && s.continuity === CONTINUITY.VIDEO && i > 0 && !isChangeScene(s, i);
}

export function parseScenes(text) {
  return String(text ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}

// @ de la línea que no están en la biblioteca. Sin biblioteca (null) faltan TODAS.
function missingTagsOf(text, library) {
  return library ? resolveRefs(text, library).missingTags : findTags(text);
}

// Una sola escena (i 0-based): la que se edita. Las ya hechas no se vuelven a mirar.
// firstText: texto de la escena 1 (en toma continua decide si la escena es de cambio).
export function validateScene(text, i, library, continuity = CONTINUITY.PHOTO, firstText = "") {
  const fail = (error) => ({ ok: false, error });
  // Toma continua: desde la escena 2 no hay foto ni referencias (el vídeo quita las @), salvo en
  // las escenas de cambio (@ nueva), que llevan foto final y se validan como una foto.
  if (continuity === CONTINUITY.VIDEO && i > 0 && newTags(firstText, text).length === 0) return { ok: true, error: null };
  const n = findTags(text).length;
  if (i === 0 && n === 0) return fail("La escena 1 necesita al menos una referencia (@avatar, @producto…).");
  // En las escenas siguientes el fotograma anterior ocupa una de las menciones.
  if (n + (i > 0 ? 1 : 0) > MAX_MENTIONS_PER_PHOTO) {
    const extra = i > 0 ? ", contando el último fotograma de la escena anterior" : "";
    return fail(`La escena ${i + 1} tiene demasiadas referencias (máximo ${MAX_MENTIONS_PER_PHOTO}${extra}).`);
  }
  const missing = missingTagsOf(text, library);
  if (missing.length) return fail(`La referencia @${missing[0]} no está en tu biblioteca activa.`);
  return { ok: true, error: null };
}

export function validateStory(scenes, library, continuity = CONTINUITY.PHOTO) {
  const fail = (error) => ({ ok: false, error });
  if (!scenes || scenes.length === 0) return fail("Escribe al menos una escena.");
  if (scenes.length > MAX_STORY_SCENES) return fail(`Máximo ${MAX_STORY_SCENES} escenas.`);
  for (let i = 0; i < scenes.length; i++) {
    const v = validateScene(scenes[i], i, library, continuity, scenes[0]);
    if (!v.ok) return v;
  }
  return { ok: true, error: null };
}

// n = número (1-based) de la escena ANTERIOR.
export function frameTag(n) {
  return "fotograma" + n;
}

// Se añade a TODAS las fotos (también la 1: así se probó en la Fase 0 y salió bien).
export const PRODUCT_FIDELITY = "Los productos exactamente iguales que sus referencias, con la etiqueta y el texto legibles.";

// Vídeo de una escena de cambio: se añade al texto (con él salió la transición suave en la prueba).
export const TRANSITION_TEXT = "Transición gradual y continua desde la imagen inicial hasta la final, plano continuo sin cortes.";

// change: escena de cambio de lugar/hora (foto final con los mismos personajes en el sitio nuevo). Misma
// pose y encuadre que el último fotograma: si cambian luz Y pose a la vez, Omni mete un corte (prueba 29-oct).
export function photoPrompt(scenes, i, change = false) {
  if (i === 0) return `${scenes[0]} ${PRODUCT_FIDELITY}`;
  if (change) {
    const line = String(scenes[i]).replace(/[.\s]+$/, "");
    return `Los mismos personajes que en @${frameTag(i)}, con la misma ropa, la misma pose, la misma posición y el mismo encuadre; cambia solo el lugar y la luz a: ${line}. ${PRODUCT_FIDELITY}`;
  }
  // Desde la escena 2 la foto ES el último fotograma (sin salto entre escenas): la acción de la
  // escena va solo al vídeo; de la línea solo se mencionan sus @ para que el producto salga exacto.
  const base = `Reproduce exactamente la misma imagen que @${frameTag(i)}: mismo encuadre, misma pose, mismo fondo, misma luz, misma persona y misma ropa. No añadas ninguna acción nueva.`;
  const tags = findTags(scenes[i]);
  return tags.length ? `${base} Referencias: ${tags.map((t) => "@" + t).join(" ")}. ${PRODUCT_FIDELITY}` : base;
}

export function videoPrompt(text) {
  return String(text ?? "").replace(/@/g, "");
}

// kind: "f" (fotograma de la escena anterior) | "e" (foto de la escena); n 1-based.
export function assetName(storyId, kind, n, attempt) {
  return `historia-${String(storyId).slice(0, 8)}-${kind}${n}-${attempt}.jpg`;
}

// Instante (s) del último fotograma: un poco antes del final.
export function lastFrameTime(duration) {
  return Math.max(0, duration - 0.05);
}

const blankScene = (text) => ({
  text, phase: "pending", photoKey: null, videoKey: null, frameKey: null,
  photoAttempt: 0, videoAttempt: 0, error: null,
});

export function newStory({ id, scenes, libraryId, continuity, keepColors = true }) {
  const c = continuity === CONTINUITY.PHOTO ? CONTINUITY.PHOTO : CONTINUITY.VIDEO;
  return { id, libraryId, continuity: c, keepColors: keepColors !== false, status: "waiting", current: 0, scenes: scenes.map(blankScene) };
}

// «Mantener colores entre escenas» (toma continua): el fotograma se corrige hacia los colores de la
// foto de la escena 1. Historias guardadas sin el campo (antes de la 0.6.1): activado.
export function keepsColors(s) {
  return !!s && s.continuity === CONTINUITY.VIDEO && s.keepColors !== false;
}

// Foto modelo de color: la aprobada de la escena 1 o, tras un cambio de lugar/hora, la foto final
// del último cambio hasta la escena actual. null si no se corrige o aún no existe.
export function colorAnchorKey(s) {
  if (!keepsColors(s) || !s.scenes) return null;
  for (let j = Math.min(s.current ?? 0, s.scenes.length - 1); j >= 0; j--) {
    if ((j === 0 || isChangeScene(s, j)) && s.scenes[j].photoKey) return s.scenes[j].photoKey;
  }
  return null;
}

export function isActive(s) {
  return !!s && s.status !== "done" && s.status !== "stopped";
}

const closed = (s) => !isActive(s);

// Cambia la escena actual (inmutable).
function withScene(s, patch, storyPatch = {}) {
  const scenes = s.scenes.map((sc, i) => (i === s.current ? { ...sc, ...patch } : sc));
  return { ...s, ...storyPatch, scenes };
}

const cur = (s) => s.scenes[s.current];
// Toma continua: la «foto» de la escena es el último fotograma de la anterior (miniatura y fotograma inicial).
const prevFrame = (s) => s.scenes[s.current - 1].frameKey;

export function beginPhoto(s) {
  if (closed(s) || cur(s).phase !== "pending" || isContinuous(s, s.current)) return s;
  return withScene(s, { phase: "photo", error: null }, { status: "busy" });
}

// Toma continua: escena nueva sin foto → directa al vídeo desde el último fotograma.
export function beginVideo(s) {
  if (closed(s) || cur(s).phase !== "pending" || !isContinuous(s, s.current)) return s;
  return withScene(s, { phase: "video", photoKey: prevFrame(s), error: null }, { status: "busy" });
}

export function photoReady(s, key) {
  if (closed(s) || cur(s).phase !== "photo") return s;
  return withScene(s, { phase: "photo-review", photoKey: key, error: null }, { status: "waiting" });
}

export function approvePhoto(s) {
  if (closed(s) || cur(s).phase !== "photo-review" || !cur(s).photoKey) return s;
  return withScene(s, { phase: "video", error: null }, { status: "busy" });
}

export function retryPhoto(s) {
  if (closed(s) || cur(s).phase !== "photo-review") return s;
  return withScene(s, { phase: "photo", photoKey: null, photoAttempt: cur(s).photoAttempt + 1, error: null }, { status: "busy" });
}

export function editText(s, i, text) {
  if (closed(s) || i < 0 || i >= s.scenes.length || i < s.current) return s;
  if (s.scenes[i].text === text) return s;
  if (i > s.current) {
    return { ...s, scenes: s.scenes.map((sc, k) => (k === i ? { ...sc, text } : sc)) };
  }
  const c = cur(s);
  if (c.phase === "pending") return withScene(s, { text });
  // Con el texto NUEVO se decide si es continua o de cambio (añadir/quitar una @ nueva la mueve).
  if (isContinuous(withScene(s, { text }), s.current) && (c.phase === "video-review" || c.phase === "photo-review")) {
    return withScene(s, {
      text, phase: "video", photoKey: prevFrame(s), videoKey: null, frameKey: null, videoAttempt: c.videoAttempt + 1, error: null,
    }, { status: "busy" });
  }
  if (c.phase === "photo-review" || c.phase === "video-review") {
    return withScene(s, {
      text, phase: "photo", photoKey: null, videoKey: null, frameKey: null,
      photoAttempt: c.photoAttempt + 1,
      // Si ya había vídeo, el descartado no debe compartir nombre de activo con el próximo.
      videoAttempt: c.phase === "video-review" ? c.videoAttempt + 1 : c.videoAttempt, error: null,
    }, { status: "busy" });
  }
  return s;
}

export function videoReady(s, videoKey, frameKey) {
  if (closed(s) || cur(s).phase !== "video") return s;
  return withScene(s, { phase: "video-review", videoKey, frameKey, error: null }, { status: "waiting" });
}

// videoKey de la última escena cuando el vídeo se descargó a la carpeta pero no se pudo traer al
// panel: no hay nada que mostrar, pero el usuario puede mirarlo allí y pulsar «Terminar».
export const VIDEO_IN_FOLDER = "en-carpeta";

// Solo la ÚLTIMA escena (no necesita fotograma): queda en revisión con el aviso; nunca avanza sola.
export function videoInFolder(s, note) {
  if (closed(s) || cur(s).phase !== "video" || s.current < s.scenes.length - 1) return s;
  return withScene(s, { phase: "video-review", videoKey: VIDEO_IN_FOLDER, frameKey: null, error: note }, { status: "waiting" });
}

export function approveVideo(s) {
  if (closed(s) || cur(s).phase !== "video-review" || !cur(s).videoKey) return s;
  const last = s.current >= s.scenes.length - 1;
  const done = withScene(s, { phase: "done", error: null });
  if (last) return { ...done, status: "done" };
  return { ...done, current: s.current + 1, status: "waiting" };
}

export function retryVideo(s) {
  if (closed(s) || cur(s).phase !== "video-review") return s;
  return withScene(s, {
    phase: "video", videoKey: null, frameKey: null, videoAttempt: cur(s).videoAttempt + 1, error: null,
  }, { status: "busy" });
}

export function backToPhoto(s) {
  if (closed(s) || cur(s).phase !== "video-review" || isContinuous(s, s.current)) return s;
  return withScene(s, {
    phase: "photo-review", videoKey: null, frameKey: null, videoAttempt: cur(s).videoAttempt + 1, error: null,
  }, { status: "waiting" });
}

// Un paso falló: se vuelve a la pantalla de revisión (sin el resultado) con el error, para «Reintentar».
export function failStep(s, message) {
  if (closed(s)) return s;
  const p = cur(s).phase;
  if (p === "pending" && isContinuous(s, s.current)) {
    return withScene(s, { phase: "video-review", photoKey: prevFrame(s), videoKey: null, frameKey: null, error: message }, { status: "waiting" });
  }
  if (p === "video" || p === "video-review") {
    return withScene(s, { phase: "video-review", videoKey: null, frameKey: null, error: message }, { status: "waiting" });
  }
  if (p === "pending" || p === "photo" || p === "photo-review") {
    return withScene(s, { phase: "photo-review", photoKey: null, error: message }, { status: "waiting" });
  }
  return s;
}

export function stopStory(s) {
  if (!s || s.status === "done" || s.status === "stopped") return s;
  return { ...s, status: "stopped" };
}

// Aviso de paso cortado con el botón que de verdad aparece (failStep deja vídeo → revisión de vídeo).
export function interruptedMessage(s) {
  const p = s && s.scenes && s.scenes[s.current] ? cur(s).phase : "pending";
  const video = p === "video" || p === "video-review" || (p === "pending" && isContinuous(s, s.current));
  return `Se interrumpió. Pulsa ${video ? "«Repetir vídeo»" : "«Otra foto»"}.`;
}

// Al arrancar el service worker no hay ningún paso en marcha: lo «busy» se cortó, y una escena
// «pending» (aprobada la anterior, aún sin empezar) se quedaría sin botón para seguir.
export function recoverInterrupted(s) {
  if (closed(s)) return s;
  if (s.status !== "busy" && cur(s).phase !== "pending") return s;
  return failStep(s, interruptedMessage(s));
}

export function nextStep(s) {
  if (closed(s)) return { kind: null, index: s ? s.current : 0 };
  const p = cur(s).phase;
  if (p === "pending" && isContinuous(s, s.current)) return { kind: "video", index: s.current };
  if (p === "pending" || p === "photo") return { kind: "photo", index: s.current };
  if (p === "video") return { kind: "video", index: s.current };
  return { kind: null, index: s.current };
}

export function progress(s) {
  const total = s.scenes.length;
  const done = s.scenes.filter((sc) => sc.phase === "done").length;
  return { done, total, minutesLeft: (total - done) * MINUTES_PER_SCENE };
}

// --- Peticiones a Flow (las usa story-runner.js) ---------------------------------------------
// Clave de una imagen/vídeo de la historia en IndexedDB: única por escena (0-based) e intento.
// kind: "photo" | "video" | "frame".
export function mediaKey(kind, i, attempt) {
  return `${kind}-${i}-${attempt}`;
}

// GENERATE de la foto de la escena i: las @ de la línea (biblioteca de la historia) y, desde la
// escena 2, el último fotograma de la anterior. Formato = el de vídeo (la foto será su fotograma).
export function photoRequest(story, i, settings, library) {
  const sc = story.scenes[i];
  const resolved = resolveRefs(sc.text, library);
  const { refs, missing: gone } = refsForGeneration({ refs: resolved.refs }, library);
  // Borrada de la biblioteca tras «Empezar», o la biblioteca ya no existe (null: faltan todas).
  const missing = library ? [...resolved.missingTags, ...gone] : findTags(sc.text);
  const out = refs.map(({ tag, imageKey, hash, name }) => ({ tag, imageKey, hash, name }));
  if (i > 0) {
    const prev = story.scenes[i - 1];
    out.push({
      tag: frameTag(i), imageKey: prev.frameKey, hash: prev.frameKey,
      name: assetName(story.id, "f", i, prev.videoAttempt + 1), source: "story",
    });
  }
  const request = {
    mode: "image",
    prompt: photoPrompt(story.scenes.map((x) => x.text), i, isChangeScene(story, i)),
    refs: out,
    frame: null,
    aspectRatio: coerceVideoRatio(settings.videoAspectRatio),
    model: settings.model,
    maxTimeSec: settings.maxTimePerGeneration,
  };
  return { request, missing };
}

// GENERATE del vídeo de la escena i: la foto aprobada en «Iniciar» y el texto sin @. En toma continua,
// el último fotograma de la escena anterior (se sube con su nombre de fotograma: no hay copia de foto);
// en una escena de cambio, además, la foto final aprobada en «Finalizar».
export function videoRequest(story, i, settings) {
  const sc = story.scenes[i];
  const change = isChangeScene(story, i);
  const photo = { imageKey: sc.photoKey, hash: sc.photoKey, name: assetName(story.id, "e", i + 1, sc.photoAttempt + 1), source: "story" };
  let frame = photo;
  if (isContinuous(story, i) || change) {
    const prev = story.scenes[i - 1];
    frame = { imageKey: prev.frameKey, hash: prev.frameKey, name: assetName(story.id, "f", i, prev.videoAttempt + 1), source: "story" };
  }
  return {
    mode: "video",
    prompt: change ? `${videoPrompt(sc.text)} ${TRANSITION_TEXT}` : videoPrompt(sc.text),
    refs: [],
    frame,
    endFrame: change ? photo : null, // cambio de lugar/hora: la foto final aprobada en «Finalizar»
    aspectRatio: coerceVideoRatio(settings.videoAspectRatio),
    model: settings.model,
    videoModel: settings.videoModel,
    videoResolution: settings.videoResolution,
    videoDuration: settings.videoDuration,
    maxTimeSec: settings.maxTimeVideo,
  };
}

// Fallo de un paso (step: "photo" | "video" | "frame"): mensaje para el panel (el de pausa de
// Flow si lo hay) y el `paso` de la telemetría.
const STEP_FAIL = {
  photo: { message: "Flow no generó la foto. Pulsa «Otra foto».", paso: "historia-foto" },
  video: { message: "Flow no generó el vídeo. Pulsa «Repetir vídeo».", paso: "historia-video" },
  frame: { message: "No se pudo sacar el último fotograma. Pulsa «Repetir vídeo».", paso: "historia-fotograma" },
};
const RETRY_BUTTON = { photo: "«Otra foto»", video: "«Repetir vídeo»", frame: "«Repetir vídeo»" };
const FRAME_VIDEO_SAVED = "El vídeo se guardó en tu carpeta, pero no se pudo sacar su último fotograma. " +
  "«Repetir vídeo» hace uno nuevo (gasta créditos).";
// 0.6.4 (cliente 2026-11-03): Google respondió 403 al vídeo. La descarga de Chrome solo había EMPEZADO
// (luego SERVER_FORBIDDEN), así que no se puede decir que se guardó. Le pasó a un solo cliente (VPN/proxy).
const VIDEO_BLOCKED = "Google no dejó bajar el vídeo (bloqueo 403): no llegó a tu carpeta y la historia no pudo seguir. " +
  "El vídeo sí está en tu proyecto de Google Flow: puedes bajarlo desde ahí. Si usas VPN, proxy o un " +
  "programa de privacidad web, apágalo, recarga Flow (F5) y pulsa «Repetir vídeo» (gasta créditos).";
// El medio ya bajado (data: URL base64) como datos para guardarlo en la carpeta sin volver a pedirlo.
export function savedCopy(dataUrl, media) {
  const m = /^data:([^;,]+);base64,(.+)$/s.exec(String(dataUrl ?? ""));
  return m ? { kind: "base64", mime: m[1], value: m[2], media } : null;
}

export function mediaBlocked(error) {
  return /\b403\b|FORBIDDEN/i.test(String(error ?? ""));
}
export const VIDEO_SAVED_NO_PREVIEW = "El vídeo se guardó en tu carpeta, pero no se pudo mostrar aquí. " +
  "«Repetir vídeo» hace uno nuevo (gasta créditos).";

// Los avisos de pausa/depurador son del lote («Lote en pausa… pulsa Iniciar»): en la historia el botón
// que vale es el de repetir el paso (Iniciar está bloqueado mientras hay una historia).
export function storyPauseText(step, msg) {
  const button = RETRY_BUTTON[step] || RETRY_BUTTON.photo;
  return String(msg)
    .replace(/Lote en pausa:\s*(\S)/g, (_, c) => c.toUpperCase())
    .replace(/pulsa Iniciar/g, `pulsa ${button}`)
    .replace(/Pulsa Iniciar/g, `Pulsa ${button}`);
}

// opts.videoSaved: el vídeo se descargó bien y solo falló traerlo al panel / sacar el último fotograma.
export function stepFailure(step, pauseMsg, opts = {}) {
  const f = STEP_FAIL[step] || STEP_FAIL.photo;
  if (pauseMsg) return { message: storyPauseText(step, pauseMsg), paso: f.paso };
  // 0.6.5: el modelo o la duración no se aplicaron: el aviso genérico ocultaba cómo arreglarlo.
  const base = String(opts.code ?? "").split(":")[0];
  if (base === MODEL_UNAVAILABLE || base === DURATION_NOT_APPLIED) {
    return { message: `${errorText(opts.code)} Después pulsa ${RETRY_BUTTON[step] || RETRY_BUTTON.photo}.`, paso: f.paso };
  }
  // 0.6.2: repetirla igual vuelve a fallar (el cliente de la frutinovela la repitió muchas veces).
  if (opts.rejected) {
    const what = step === "photo" ? "esta foto" : "esta escena";
    return { message: `Google rechazó ${what} por su contenido. Cambia el texto de la escena: repetirla igual volverá a fallar y suma un rechazo (si se acumulan, Google puede frenar tu cuenta).`, paso: f.paso };
  }
  if ((step === "frame" || step === "video") && opts.blocked) return { message: VIDEO_BLOCKED, paso: f.paso };
  if (step === "frame" && opts.videoSaved) return { message: FRAME_VIDEO_SAVED, paso: f.paso };
  if (step === "video" && opts.videoSaved) return { message: VIDEO_SAVED_NO_PREVIEW, paso: f.paso };
  return { message: f.message, paso: f.paso };
}
