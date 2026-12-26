// Modelo de cola: lógica pura, sin dependencias de chrome.* ni DOM.
// Todas las funciones son puras (no mutan; devuelven arrays/objetos nuevos).

// Una línea puede llevar un nombre de archivo y el prompt separados por "|":
//   "SCENE 1 | un robot en el desierto"  ->  name="SCENE 1", prompt="un robot..."
// El nombre se usa tal cual para el archivo descargado; a Flow solo se le manda
// el prompt. Solo separa en el PRIMER "|" (así el prompt puede contener "|").
// Si no hay "|", o el prompt queda vacío, name=null y se usa toda la línea como
// prompt (evita generar una imagen a partir de un texto vacío).
export function parseLine(line) {
  const raw = String(line);
  const i = raw.indexOf("|");
  if (i === -1) return { name: null, prompt: raw.trim() };
  const name = raw.slice(0, i).trim();
  const prompt = raw.slice(i + 1).trim();
  if (!name || !prompt) return { name: null, prompt: (prompt || name).trim() };
  return { name, prompt };
}

// `media`: modo activo al añadir el prompt (image|video). Cada ítem se genera en SU
// modo, así un lote puede mezclar imágenes y vídeos.
export function createItem(line, media = "image") {
  const { name, prompt } = parseLine(line);
  return {
    id: crypto.randomUUID(),
    name,
    prompt,
    media,
    status: "pending",
    attempts: 0,
    imageUrl: null,
    error: null,
    createdAt: Date.now(),
  };
}

export function parsePrompts(text) {
  return text.split("\n").map((l) => l.trim()).filter((l) => l.length > 0);
}

export function counts(queue) {
  const c = { pending: 0, running: 0, done: 0, error: 0, total: queue.length };
  for (const it of queue) c[it.status]++;
  return c;
}

function update(queue, id, patch) {
  return queue.map((it) => (it.id === id ? { ...it, ...patch } : it));
}

// skipRefs: salta los ítems con referencias (cupo diario de referencias agotado).
export function nextPending(queue, { skipRefs = false } = {}) {
  return queue.find((it) => it.status === "pending" && !(skipRefs && hasRefs(it))) || null;
}

export function hasRefs(item) {
  return Array.isArray(item?.refs) && item.refs.length > 0; // imagen o vídeo (función 003)
}

// Foto→Vídeo (función 004): el ítem lleva la imagen que va como primer fotograma.
export function hasFrame(item) {
  return !!item?.frame?.imageKey;
}
// Rondas: cada vez que un ítem Foto→Vídeo termina en ERROR. A las MAX_FAIL_ROUNDS deja de
// reintentarse ("Reintentar errores" no lo relanza) y el panel ofrece «Editar».
export const MAX_FAIL_ROUNDS = 3;
const roundPatch = (it, status) => (status === "error" && hasFrame(it) ? { failRounds: (it.failRounds || 0) + 1 } : {});
export function needsEdit(item) {
  return hasFrame(item) && item.status === "error" && (item.failRounds || 0) >= MAX_FAIL_ROUNDS;
}

// Corrección manual del mapeo: el ítem queda marcado y Auto-Tag no lo pisa sin preguntar.
export function setItemRefs(queue, id, refs) {
  return update(queue, id, { refs, refsManual: true });
}

export function markRunning(queue, id) {
  return update(queue, id, { status: "running" });
}

export function markDone(queue, id, imageUrl, media) {
  return update(queue, id, { status: "done", imageUrl, error: null, ...(media ? { media } : {}) });
}

// Ítems hechos de un tipo (image|video). Los antiguos sin `media` son imágenes.
export function countDone(queue, media = "image") {
  return queue.filter((i) => i.status === "done" && (i.media || "image") === media).length;
}

export function registerFailure(queue, id, maxRetries, error) {
  return queue.map((it) => {
    if (it.id !== id) return it;
    const attempts = it.attempts + 1;
    const status = attempts > maxRetries ? "error" : "pending";
    return { ...it, attempts, status, error: status === "error" ? error : null, ...roundPatch(it, status) };
  });
}

export function requeueErrors(queue) {
  return queue.map((it) =>
    it.status === "error" && !needsEdit(it) ? { ...it, status: "pending", attempts: 0, error: null } : it
  );
}

// «Editar» (Foto→Vídeo): corrige prompt / nombre / imagen y vuelve a la cola desde cero.
export function editFrameItem(queue, id, { prompt, name, frame } = {}) {
  const p = String(prompt ?? "").trim();
  if (!p) return queue;
  const n = String(name ?? "").trim();
  return update(queue, id, {
    prompt: p, name: n || null, ...(frame ? { frame } : {}),
    status: "pending", attempts: 0, failRounds: 0, error: null,
  });
}

export function removeItem(queue, id) {
  return queue.filter((it) => it.id !== id);
}

// Motivo de error cuando Flow rechaza el prompt (p. ej. por sus políticas de contenido).
// Es permanente: reintentar casi nunca cambia el resultado y solo hace esperar.
export const REJECTED_BY_FLOW = "rechazado por Flow (políticas)";
// El vídeo YA se generó en Flow pero no se obtuvo la URL firmada para descargarlo.
// Reintentar lo regeneraría (créditos de vídeo gastados y duplicados): no se reintenta.
export const VIDEO_NOT_DOWNLOADED = "vídeo generado en Flow, no se pudo descargar (bájalo desde Flow)";
// Igual con una IMAGEN: Flow la generó pero no dio su URL firmada (la de la red da 403 y se
// guardaba un .xml de error). No se descarga nada roto y no se reintenta (gastaría créditos).
export const IMAGE_NOT_DOWNLOADED = "imagen generada en Flow, no se pudo descargar (bájala desde Flow)";
// El modelo elegido ya no existe en Flow ("modelo-no-disponible:<nombre>"): generar con
// otro modelo gastaría créditos en algo no pedido, y reintentar no lo arregla.
export const MODEL_UNAVAILABLE = "modelo-no-disponible";
// 0.6.5: Omni 1.2 — la barra de duración de Flow no quedó en los segundos pedidos: no se genera (podría costar más).
export const DURATION_NOT_APPLIED = "duracion-no-aplicada";
// Google Flow frenó las generaciones ("Hemos detectado actividad inusual"). No es culpa del
// prompt: el lote se pausa y el ítem vuelve a la cola sin gastar intento.
export const UNUSUAL_ACTIVITY = "actividad-inusual";
export function requeueWithoutAttempt(queue, id) {
  return update(queue, id, { status: "pending", error: null });
}

// Un lote cortado a medias (Stop, recargar la extensión, Chrome cerrado) dejaba el prompt en
// "running" para siempre: nextPending no lo vuelve a tomar y el panel lo mostraba "generando".
export function releaseRunning(queue) {
  return queue.map((it) => (it.status === "running" ? { ...it, status: "pending", error: null } : it));
}

// Error al pedir la imagen de una referencia para subirla: si el navegador ya no la tiene, la
// referencia no existe (permanente, no se reintenta); cualquier otro fallo es de subida.
export function refImageErrorCode(respError, tag) {
  return `${respError === REF_MISSING ? REF_MISSING : REF_UPLOAD_FAILED}:${tag}`;
}

// Frase clara para el panel a partir del código de error guardado en el ítem (antes se veía el
// código tal cual, p. ej. "ref-imagen-no-existe:hero"). Lo que ya es legible o no se conoce, tal cual.
const errorTexts = () => ({
  timeout: "Google Flow tardó demasiado y se agotó el tiempo de espera.",
  "modo-imagen-no-aplicado": "No se pudo poner Google Flow en modo imagen.",
  "modo-video-no-aplicado": "No se pudo poner Google Flow en modo vídeo.",
  "overlay-no-abrio": "No se abrió el menú de ajustes de Google Flow.",
  "no-settings-button": "No se encontró el botón de ajustes de Google Flow.",
  "no-prompt-input": "No se encontró la caja de texto de Google Flow.",
  "boton-generar-no-activo": "El botón «Generar» de Google Flow no se activó.",
  "sin-content-script": "No se pudo conectar con la pestaña de Google Flow: recárgala (F5).",
  cuota: "Google Flow indicó que llegaste a su límite.",
  [UNUSUAL_ACTIVITY]: "Google Flow detectó actividad inusual.",
  [REF_QUOTA]: "Has usado tus generaciones con referencias de hoy.",
  [FRAME_MISSING]: "La imagen de este vídeo ya no existe.",
  [FRAME_UPLOAD_FAILED]: "No se pudo subir la imagen a Google Flow.",
  [FRAME_NOT_SET]: "No se pudo poner la imagen como primer fotograma.",
  [FRAME_WRONG]: "Google Flow puso otra imagen como primer fotograma: no se generó.",
  [PROMPT_MISMATCH]: "El texto en Google Flow no coincidía con el prompt: no se generó.",
  [FRAMES_MODE_FAILED]: "No se pudo poner Google Flow en modo Fotogramas.",
  [FRAME_QUOTA]: "Has alcanzado el límite diario de vídeos animados de la versión personal.",
  "modelo-no-aplicado": "Google Flow no confirmó el modelo elegido: no se generó.",
  "x1-no-encontrado": "Google Flow no ofrece la cantidad x1 en este modo: no se generó para no gastar créditos de más.",
  "x1-no-aplicado": "Google Flow no confirmó la cantidad x1: no se generó para no gastar créditos de más.",
  "ratio-no-encontrado": "No se encontró la relación de aspecto elegida en los ajustes de Google Flow.",
  "ratio-no-aplicado": "Google Flow no confirmó la relación de aspecto elegida.",
  "resolucion-no-aplicada": "Google Flow no confirmó la resolución elegida.",
  "duracion-no-aplicada": "Google Flow no confirmó la duración elegida.",
  "submodo-no-aplicado": "No se pudo seleccionar el submodo de vídeo en Google Flow.",
  "ajustes-no-aplicados": "No se pudieron aplicar los ajustes de generación de Google Flow.",
}); // función: algunas constantes se declaran más abajo en el archivo
const tagList = (s) => String(s || "").split(",").filter(Boolean).map((t) => "@" + t);
export function errorText(error) {
  if (error == null) return "";
  const e = String(error);
  const i = e.indexOf(":");
  const base = i < 0 ? e : e.slice(0, i);
  const detail = i < 0 ? "" : e.slice(i + 1);
  if (base === REF_MISSING) return `La referencia ${tagList(detail).join(", ")} ya no existe en tu biblioteca.`;
  if (base === REF_UPLOAD_FAILED) return `No se pudo subir la referencia ${tagList(detail).join(", ")} a Google Flow.`;
  if (base === REF_MENTION_FAILED) {
    const tags = tagList(detail);
    return tags.length > 1
      ? `No se pudieron adjuntar las referencias ${tags.join(", ")} en Google Flow.`
      : `No se pudo adjuntar la referencia ${tags.join("")} en Google Flow.`;
  }
  if (base === DURATION_NOT_APPLIED) return `Flow no aceptó la duración del vídeo (${detail}). No se generó para no gastar créditos de más: revisa la duración en Ajustes.`;
  if (base === MODEL_UNAVAILABLE) return `El modelo «${detail}» no está disponible en tu Google Flow: elige otro en Ajustes.`;
  if (base === MODEL_AMBIGUOUS) return `El modelo «${detail}» coincide con varias opciones del menú de Google Flow: no se eligió ninguna. Selecciona un modelo distinto en Ajustes.`;
  if (base === MODEL_PICKER_HIDDEN) return "El selector de modelo de Google Flow está oculto (a menudo porque el modo agente está activo). Cierra el panel de agente, apaga «Flow agent»/«Agente» y pulsa Iniciar.";
  if (base === DIRECT_COMMAND_FAILED) return "No se pudo activar el comando directo de Google Flow (/image, /video o /animate). Recarga Flow (F5), comprueba que la caja de prompt esté visible y pulsa Iniciar. No se generó nada.";
  if (base === COMPOSER_UI_UNKNOWN) return "La caja de prompt de Google Flow no muestra un compositor reconocible. Recarga Flow (F5), cierra el panel de agente y apaga «Flow agent»/«Agente»; si sigue igual, revisa la instalación. No se generó nada.";
  if (base === SETTINGS_NOT_CLOSED) return "El panel de ajustes de Google Flow no se cerró tras aplicar la configuración. Recarga Flow (F5) y pulsa Iniciar. No se generó nada.";
  if (base === "modelo-no-aplicado") return errorTexts()["modelo-no-aplicado"];
  if (base === "ratio-no-encontrado") return `No se encontró la relación de aspecto${detail ? " " + detail : " elegida"} en los ajustes de Google Flow.`;
  if (base === "modelo-menu-no-abre") return `No se abrió el menú de modelos de Google Flow (${detail || "sin detalle"}). No se generó nada.`;
  if (base === "clic-generar-fallo" && detail === "sin-efecto") return "Flow no recibió el prompt (el clic en «Generar» no entró). Se vuelve a intentar.";
  if (base === "clic-generar-fallo") return `No se pudo pulsar «Generar» en Google Flow (${detail}).`;
  return errorTexts()[e] || e;
}

// Cambios de estado al pulsar Iniciar. Los contadores de cuota se administran localmente.
// el contador local se reinicia a medianoche UTC). Con un bucle vivo
// no se toca la cola (su prompt en curso sigue siendo suyo).
export function startPatch(state, looping) {
  return {
    isRunning: true, lastError: "", pauseAction: "", videoLocked: false, refQuotaDay: null,
    ...(looping ? {} : { queue: releaseRunning(state.queue || []), currentId: null, starting: true }),
  };
}

// «Reintentar»: vuelve a poner en cola los fallidos reintentables y, si hay alguno y el lote está
// parado, lo arranca (antes había que pulsar también Iniciar y confundía). Con el bucle vivo solo reencola.
export function retryPatch(state, looping) {
  const before = state.queue || [];
  const queue = requeueErrors(before);
  const any = queue.some((it, i) => it.status === "pending" && before[i].status === "error");
  if (!any) return { queue: before };
  if (looping) return { queue };
  return startPatch({ ...state, queue }, false);
}

// «Guardar y reintentar» (Editar, Foto→Vídeo): aplica la edición y, si el lote está parado, lo arranca.
export function editPatch(state, looping, id, edit) {
  const before = state.queue || [];
  const queue = editFrameItem(before, id, edit);
  if (queue === before) return { queue: before };
  if (looping) return { queue };
  return startPatch({ ...state, queue }, false);
}

// Otros errores de Flow que no dependen del prompt (2026-10-03): la pestaña no está dentro
// de un proyecto, o el modo "Agente" de Flow está activado y no se pudo apagar.
// 0.6.3: una descarga cortada por un fallo pasajero de red (NETWORK_FAILED… ya visto en 0.5.x–0.6.2)
// se reintenta sola: reanudar si Chrome puede; si no, volver a descargar la misma URL con el mismo
// nombre. Lo que no es pasajero (403, el usuario canceló, disco lleno…) falla como antes.
export const MAX_DOWNLOAD_RETRIES = 3;
const TRANSIENT_DOWNLOAD_ERRORS = new Set([
  "NETWORK_FAILED", "NETWORK_TIMEOUT", "NETWORK_DISCONNECTED", "NETWORK_SERVER_DOWN",
  "SERVER_FAILED", "SERVER_UNREACHABLE", "SERVER_CONTENT_LENGTH_MISMATCH", "FILE_TRANSIENT_ERROR",
]);
export function downloadRetryAction({ error, attempts = 0, canResume = false } = {}) {
  if (!TRANSIENT_DOWNLOAD_ERRORS.has(String(error ?? "")) || attempts >= MAX_DOWNLOAD_RETRIES) return "fail";
  return canResume ? "resume" : "redownload";
}

// Texto del panel cuando Chrome interrumpe una descarga. USER_CANCELED casi siempre es el
// «Guardar como» de Chrome (ajuste «Preguntar dónde…» activado) cerrado sin guardar.
export function downloadInterruptedText(code) {
  if (code === "USER_CANCELED") {
    return "Chrome te pidió elegir dónde guardar y se canceló. Para que se guarde solo: abre chrome://settings/downloads y desactiva «Preguntar dónde se guardará cada archivo antes de descargarlo».";
  }
  return "Descarga interrumpida: " + code;
}

export const NOT_IN_PROJECT = "fuera-de-proyecto";

// Bibliotecas de referencias (función 001). "ref-imagen-no-existe:<tag>" es permanente (reintentar
// no la hace aparecer); subida y mención pueden ser un fallo puntual de Flow.
export const REF_MISSING = "ref-imagen-no-existe";
export const REF_UPLOAD_FAILED = "ref-subida-fallo";
export const REF_MENTION_FAILED = "ref-mencion-fallo";
export const REF_QUOTA = "ref-cupo-agotado";
export const AGENT_MODE_ON = "modo-agente-activo";
// 0.8.26: compositor agent-centric (Flow 2026-12-15) y panel de ajustes migrado.
// El comando directo no se pudo montar/verificar (chip + botón de ajustes visible): no se pulsa Generar.
export const DIRECT_COMMAND_FAILED = "comando-directo-fallo";
// La página no muestra un compositor conocido (ni clásico, ni comandos directos, ni agente recuperable).
export const COMPOSER_UI_UNKNOWN = "interfaz-flow-desconocida";
// El modelo pedido casó con más de una entrada del menú de Flow: no se adivina la tarifa.
export const MODEL_AMBIGUOUS = "modelo-ambiguo";
// El selector de modelo existe pero está oculto (forma típica del modo agente): nunca se lee su texto.
export const MODEL_PICKER_HIDDEN = "modelo-campo-oculto";
// Quedaron overlays de ajustes/menú visibles tras los 2 Escape: no se escribe ni se genera.
export const SETTINGS_NOT_CLOSED = "ajustes-no-cerrados";
// Menú de ajustes sin selector Imagen/Vídeo, botón de ajustes vacío y SIN botón «Agente»: no es el
// modo Agente sino una versión de Flow que aún no conocemos (telemetría 16-26 oct). Se para igual
// (no se sabe el modo, no se gastan créditos) pero sin mandar a apagar un Agente que no existe.
export const FLOW_MENU_UNKNOWN = "menu-flow-distinto";
// 0.6.4: sin puntos en Flow, el botón Generar es un candado y Flow pide el modelo gratis (Lower Priority).
export const NEEDS_LOWER_PRIORITY = "flow-sin-puntos";
export function modeMissingError({ looksAgent, chipFound }) {
  if (!looksAgent) return null;
  return chipFound ? AGENT_MODE_ON : FLOW_MENU_UNKNOWN;
}
// El botón Generar quedó fuera de la ventana (p. ej. la barra de Flow creció con una imagen
// adjunta en una ventana baja): el clic de confianza no llega y solo se agotaba el tiempo.
export const GENERATE_OFFSCREEN = "boton-generar-fuera-de-vista";
// El usuario pulsó Stop a mitad de un prompt (no es un fallo: vuelve a la cola sin gastar intento).
export const STOPPED = "detenido";
// Flow muestra su aviso de derechos al subir una imagen de referencia: lo decide el usuario.
export const RIGHTS_NOTICE = "aviso-derechos-flow";
// Foto→Vídeo (función 004).
export const FRAME_MISSING = "frame-sin-imagen";
export const FRAME_UPLOAD_FAILED = "frame-subida-fallo";
export const FRAME_NOT_SET = "frame-no-aplicado";
export const FRAME_WRONG = "frame-equivocado";
export const PROMPT_MISMATCH = "prompt-no-coincide";
export const FRAMES_MODE_FAILED = "modo-fotogramas-no-aplicado";
export const FRAME_QUOTA = "frame-cupo-agotado";
// Código de error que el content devuelve al background. Tras Stop, muchas esperas tragan la
// interrupción y fallan "a su manera" (overlay-no-abrio, imagen no descargada…): eso no es un
// fallo del prompt, así que cuenta como detenido (vuelve a la cola sin gastar intento).
export function generationErrorCode(message, aborted) {
  return aborted ? STOPPED : message;
}

// Mensaje del panel si el error debe PAUSAR el lote (el ítem vuelve a la cola sin gastar
// intento); null si es un fallo normal del prompt.
const BATCH_PAUSE_MESSAGES = {
  [UNUSUAL_ACTIVITY]:
    "Google Flow ha detectado actividad inusual y ha frenado las generaciones. Lote en pausa: " +
    "espera el tiempo que indica el aviso naranja de arriba, recarga Flow (F5) y pulsa Iniciar. No se ha perdido nada.",
  [NOT_IN_PROJECT]:
    "Abre un proyecto en Google Flow (entra en uno o crea uno nuevo) y pulsa Iniciar. No se ha perdido nada.",
  [AGENT_MODE_ON]:
    "Cierra el panel de agente de Google Flow (si está abierto) y apaga el interruptor «Flow agent»/«Agente» " +
    "(junto a la caja donde escribes) y pulsa Iniciar. No se ha perdido nada.",
  [DIRECT_COMMAND_FAILED]:
    "No se pudo activar el comando directo (/image, /video o /animate) del compositor nuevo de Google Flow. " +
    "Recarga Flow (F5), comprueba que la caja de prompt esté visible sin ventanas encima y pulsa Iniciar. " +
    "No se ha pulsado Generar ni se ha perdido nada.",
  [COMPOSER_UI_UNKNOWN]:
    "Google Flow muestra una caja de prompt que no reconocemos. Recarga Flow (F5), cierra el panel de agente y " +
    "apaga «Flow agent»/«Agente»; si vuelve a salir, revisa la instalación. No se ha pulsado Generar ni se ha perdido nada.",
  [MODEL_AMBIGUOUS]:
    "El modelo elegido coincide con varias entradas del menú de Google Flow y no se adivinó cuál se cobraría. " +
    "Elige otro modelo en Ajustes de FlowForge (o actualiza la lista) y pulsa Iniciar. No se ha perdido nada.",
  [MODEL_PICKER_HIDDEN]:
    "El selector de modelo de Google Flow está oculto. Cierra el panel de agente y apaga «Flow agent»/«Agente»; " +
    "si sigue oculto, recarga Flow (F5) y pulsa Iniciar. No se ha perdido nada.",
  [SETTINGS_NOT_CLOSED]:
    "El panel de ajustes de Google Flow no se cerró después de configurarlo. Recarga Flow (F5) y pulsa Iniciar. " +
    "No se ha pulsado Generar ni se ha perdido nada.",
  [FLOW_MENU_UNKNOWN]:
    "Tu Google Flow muestra un menú de ajustes distinto y no podemos elegir Imagen/Vídeo. Recarga Flow (F5) y " +
    "pulsa Iniciar; si vuelve a salir este aviso, revisa la instalación y vuelve a intentarlo. No se ha perdido nada.",
  [NEEDS_LOWER_PRIORITY]:
    "Te has quedado sin puntos en Google Flow para este modelo de vídeo (sale un candado en Flow). Para seguir " +
    "gratis, en Ajustes de FlowForge elige el modelo «Veo 3.1 - Lite [Lower Priority]» y pulsa Iniciar. " +
    "No se ha perdido nada.",
  [RIGHTS_NOTICE]:
    "Google Flow te pide confirmar que tienes los derechos de las imágenes que subes. Lee el aviso en la pestaña " +
    "de Flow y, si estás de acuerdo, acéptalo (con «No volver a mostrar» no te lo volverá a pedir). Después pulsa " +
    "Iniciar. No se ha perdido nada.",
  [GENERATE_OFFSCREEN]:
    "El botón de generar de Google Flow no se ve en la ventana. Maximiza la ventana de Chrome, quita las imágenes " +
    "adjuntas en la caja de Flow (con la «×») y pulsa Iniciar. No se ha perdido nada.",
};
export function batchPauseMessage(error) {
  const e = String(error ?? "");
  // El clic falló porque OTRA extensión está metida en la página: reintentar no sirve.
  if (e.startsWith("clic-generar-fallo:") && /different extension/i.test(e)) return debuggerFailureMessage(e);
  if (BATCH_PAUSE_MESSAGES[e]) return BATCH_PAUSE_MESSAGES[e];
  // 0.8.26: errores con detalle tras «:» (p. ej. comando-directo-fallo:motion_blur) pausan igual.
  const base = e.split(":")[0];
  return BATCH_PAUSE_MESSAGES[base] || null;
}

// Mensaje del panel si no se puede adjuntar chrome.debugger (clic automático). Chrome lo
// prohíbe si OTRA extensión ha metido contenido en la página ("Cannot access a
// chrome-extension:// URL of different extension") o si hay DevTools abiertas en la pestaña.
export function debuggerFailureMessage(detail) {
  const d = String(detail ?? "");
  if (/chrome-extension:\/\/|different extension/i.test(d)) {
    return "Otra extensión de tu Chrome está metida en la página de Google Flow y bloquea el clic automático. " +
      "Desactiva las demás extensiones (traductores, asistentes de IA, gestores de contraseñas…) en chrome://extensions, " +
      "recarga Flow (F5) y pulsa Iniciar. No se ha perdido nada.";
  }
  return "No se pudo iniciar el clic automático. Cierra las DevTools (F12) de la pestaña de Flow, recárgala (F5) y pulsa Iniciar. Detalle: " + d;
}

// La descarga del medio falló o se interrumpió: el ítem no se da por HECHO. Error permanente
// (está generado en Flow; reintentar lo regeneraría).
export function markDownloadFailed(queue, id) {
  return queue.map((it) =>
    it.id === id
      ? { ...it, status: "error", error: it.media === "video" ? VIDEO_NOT_DOWNLOADED : IMAGE_NOT_DOWNLOADED, ...roundPatch(it, "error") }
      : it
  );
}

export function isPermanentError(error) {
  const e = String(error ?? "");
  return e === REJECTED_BY_FLOW || e === VIDEO_NOT_DOWNLOADED || e === IMAGE_NOT_DOWNLOADED ||
    e.split(":")[0] === MODEL_UNAVAILABLE || e.split(":")[0] === REF_MISSING || e === FRAME_MISSING;
}

// Reintentos que le quedan a un ítem tras este fallo. Un VÍDEO que agota el tiempo no se
// reintenta: Flow puede seguir generándolo y un reintento lanzaría otro vídeo (caro).
export function retriesFor(item, error, maxRetries) {
  if (isPermanentError(error)) return 0;
  if (item?.media === "video" && error === "timeout") return 0;
  return maxRetries;
}

// Estado del lote en el panel. «Preparando…» desde que se pulsa Iniciar hasta que arranca el
// primer prompt (comprobaciones locales y la pestaña): sin él parecía que Iniciar no
// hacía caso y se pulsaba otra vez.
export function runStateText(state, rest = "") {
  if (!state?.isRunning) return "Parado";
  if (rest) return rest;
  return state.starting ? "Preparando…" : "Generando";
}
