// Contrato de mensajes entre UI (side panel), background (service worker)
// y content script (flow-agent), más los ajustes por defecto.

export const MSG = {
  // UI -> background
  START: "START",
  STOP: "STOP",
  RESUME: "RESUME",
  ADD_PROMPTS: "ADD_PROMPTS",
  CLEAR_QUEUE: "CLEAR_QUEUE",
  RETRY_ERRORS: "RETRY_ERRORS",
  GET_STATE: "GET_STATE",
  UPDATE_SETTINGS: "UPDATE_SETTINGS",
  // Diagnóstico (nuevo 0.8.3): comprobar estado del content script y pestaña
  DIAGNOSE: "DIAGNOSE",
  // Bibliotecas de referencias (función 001)
  AUTO_TAG: "AUTO_TAG",           // UI -> bg: {overwriteManual} => {ok, summary}
  SET_ITEM_REFS: "SET_ITEM_REFS", // UI -> bg: {itemId, refs:[{refId, tag}]}
  GET_REF_IMAGE: "GET_REF_IMAGE", // content -> bg: {imageKey, source?:"frames"} => {ok, dataUrl}
  // Foto→Vídeo (función 004)
  ADD_FRAME_ITEMS: "ADD_FRAME_ITEMS", // UI -> bg: añade las parejas del borrador y arranca
  EDIT_FRAME_ITEM: "EDIT_FRAME_ITEM", // UI -> bg: {itemId, prompt, name, frame?}
  REMOVE_ITEM: "REMOVE_ITEM",         // UI -> bg: {itemId}
  CLEANUP_FRAMES: "CLEANUP_FRAMES",   // UI -> bg: borrar imágenes que ya nadie usa
  // Historia (006). El estado de la historia llega al panel en STATE_UPDATED (campo `story`).
  STORY_START: "STORY_START",   // UI -> bg: {text} => {ok, error?}
  STORY_ACTION: "STORY_ACTION", // UI -> bg: {action, index?, text?} => {ok, error?}
  STORY_GET: "STORY_GET",       // UI -> bg: => {story}
  BRAKE_IGNORED: "BRAKE_IGNORED", // UI -> bg (0.6.2): «Reintentar igualmente» pese al aviso de actividad inusual
  // background -> UI
  STATE_UPDATED: "STATE_UPDATED",
  // background -> content
  GENERATE: "GENERATE",
  STORY_MEDIA: "STORY_MEDIA", // bg -> content: {url, withFrame} => {ok, mediaDataUrl, frameDataUrl|null} | {ok:false, error}
  PING: "PING",
  // content -> background: pedir un clic REAL (de confianza) en unas coordenadas.
  // Flow exige un evento trusted para generar; un content script no puede emitirlo,
  // así que el background lo hace vía chrome.debugger (CDP Input.dispatchMouseEvent).
  TRUSTED_CLICK: "TRUSTED_CLICK",
  // content -> background: pedir un "hover" REAL (mouseMoved de confianza). Hace que
  // Flow cargue el <video> con la URL firmada de un vídeo terminado.
  TRUSTED_HOVER: "TRUSTED_HOVER",
  // content -> background: escribir texto REAL (CDP Input.insertText) donde esté el foco.
  // execCommand falla si la página no tiene el foco (p. ej. tras pulsar Iniciar en el panel).
  TRUSTED_TEXT: "TRUSTED_TEXT",
  // 0.8.26: tecla REAL (CDP Input.dispatchKeyEvent) para «/» (abre los comandos directos de
  // Flow) y «Escape» (cierra menús/paneles). Allowlist estricta en background.
  TRUSTED_KEY: "TRUSTED_KEY",
  // background -> content: el usuario pulsó Stop; cortar el prompt en curso.
  ABORT_GENERATION: "ABORT_GENERATION",
  // content -> background
  GENERATION_RESULT: "GENERATION_RESULT",
  QUOTA_REACHED: "QUOTA_REACHED",
};

export const DEFAULT_SETTINGS = {
  maxTimePerGeneration: 90, // segundos
  maxRetries: 2,
  delayBetween: 5, // segundos (mínimo efectivo 5, u 8 con Nano Banana Pro, + azar: ver pacing.js)
  downloadFolder: "FlowAutomator",
  aspectRatio: "16:9", // 16:9 | 4:3 | 1:1 | 3:4 | 9:16
  model: "Nano Banana 2.1", // Nano Banana 2 Lite | Nano Banana 2.1 | Nano Banana Pro (antes «2»: el panel lo migra solo)
  mode: "image", // image | video
  videoAspectRatio: "16:9", // 16:9 | 9:16 (independiente del formato de imagen)
  videoModel: "Omni 1.1 Flash", // Omni 1.1 Flash | Omni 1.2 Flash (0.6.5) | Veo 3.1 - Lite | Veo 3.1 - Fast | Veo 3.1 - Quality
  videoResolution: "720p", // 360p | 720p (solo Omni)
  videoDuration: "8 s", // Omni 1.1: 4/6/8/10 s · Omni 1.2: 3–15 s (barra)
  maxTimeVideo: 300, // segundos (el de imagen es maxTimePerGeneration)
  // NUEVOS 0.8.4:
  batchSize: 1, // cada cuántos prompts hacer pausa extra (1 = sin pausa extra)
  batchPauseSec: 5, // segundos de pausa extra al alcanzar batchSize
  runInBackground: true, // seguir generando aunque se cierre el panel
  // NUEVOS 0.8.6: Prompts compuestos (separar texto en múltiples prompts)
  compoundPrompts: false, // separar texto en múltiples prompts (uno por párrafo/grupo) y procesar uno a uno
  compoundSeparator: "\n\n", // separador entre prompts (línea en blanco)
};
