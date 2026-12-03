// Pantalla «Historia» (función 006): el editor de escenas y la revisión paso a paso (foto → vídeo).
// El panel NO escribe la historia: solo manda mensajes (STORY_START / STORY_ACTION) al service worker
// (story-runner.js) y pinta lo que llega en `story`. Las imágenes/vídeos se leen directo de IndexedDB.
import { makeStoryStore } from "../shared/story-store.js";
import { makeIdbImageStore } from "../shared/library-store.js";
import { MSG } from "../shared/messages.js";
import { parseScenes, progress, isActive, isContinuous, isChangeScene, MAX_STORY_SCENES, VIDEO_IN_FOLDER, CONTINUITY } from "../shared/story.js";

// Última opción de continuidad elegida (comodidad del panel; por defecto, toma continua).
const CONTINUITY_KEY = "faStoryContinuity";
function savedContinuity() {
  try { return localStorage.getItem(CONTINUITY_KEY) === CONTINUITY.PHOTO ? CONTINUITY.PHOTO : CONTINUITY.VIDEO; } catch { return CONTINUITY.VIDEO; }
}
function saveContinuity(v) {
  try { localStorage.setItem(CONTINUITY_KEY, v); } catch {}
}
// «Mantener colores entre escenas» (solo toma continua; por defecto marcada).
const KEEP_COLORS_KEY = "faStoryKeepColors";
function savedKeepColors() {
  try { return localStorage.getItem(KEEP_COLORS_KEY) !== "0"; } catch { return true; }
}
function saveKeepColors(v) {
  try { localStorage.setItem(KEEP_COLORS_KEY, v ? "1" : "0"); } catch {}
}

const CONTINUITY_OPTIONS = [
  { value: CONTINUITY.VIDEO, title: "Toma continua (sin cortes)", hint: "El vídeo empieza justo donde terminó el anterior. Solo apruebas cada vídeo. Para cambiar de lugar u hora, menciona en esa escena una @ nueva de tu biblioteca (p. ej. @playanoche)." },
  { value: CONTINUITY.PHOTO, title: "Foto nueva con el producto", hint: "Cada escena hace una foto que refuerza el producto; la apruebas y luego el vídeo. Puede notarse un pequeño salto." },
];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// Vídeo de la escena: el reproductor, o un aviso si solo está en la carpeta (VIDEO_IN_FOLDER).
const videoHtml = (key) => (key === VIDEO_IN_FOLDER
  ? `<div class="story-media story-big story-wait"><span>El vídeo está en tu carpeta de descargas</span></div>`
  : `<div class="story-media story-big"><video data-media="${esc(key)}" controls playsinline></video></div>`);

// Acciones que mandan trabajo a Flow (0.6.2: antes, confirmación si hay aviso de actividad inusual).
const GENERATING_ACTIONS = new Set(["approvePhoto", "approveVideo", "retryPhoto", "retryVideo", "editSave", "backToPhoto"]);

export function mountStory({ root, send, beforeGenerate = async () => true }) {
  const store = makeStoryStore(chrome.storage.local, makeIdbImageStore("fa-story"));
  let story = null;       // última historia recibida
  let draft = "";         // texto del editor (sobrevive a repintar)
  let note = "";          // mensaje de error de la última acción
  let viewIndex = null;   // escena ya hecha que se está mirando (null = la actual)
  let editing = false;    // editando el texto de la escena actual
  let editDraft = "";
  let continuity = savedContinuity(); // opción del editor para la próxima historia
  let keepColors = savedKeepColors();
  let lastSig = null;
  let urls = [];          // objectURLs vivos (se revocan al repintar)
  let token = 0;          // descarta cargas de medios de un repintado anterior

  const say = (t) => { note = t || ""; };

  function revokeAll() {
    for (const u of urls) URL.revokeObjectURL(u);
    urls = [];
  }

  // Carga los medios marcados con data-media="clave" (img/video o miniatura) del DOM actual.
  async function loadMedia(myToken) {
    for (const el of root.querySelectorAll("[data-media]")) {
      const rec = await store.getImage(el.dataset.media);
      if (myToken !== token) return;
      if (!rec?.blob) { el.closest(".story-media")?.classList.add("missing"); continue; }
      const u = URL.createObjectURL(rec.blob);
      urls.push(u);
      el.src = u;
    }
  }

  function paint(html) {
    token++;
    revokeAll();
    root.innerHTML = html;
    loadMedia(token);
  }

  // --- Editor (sin historia en marcha) ---------------------------------------------------------
  function editorHtml() {
    const n = parseScenes(draft).length;
    const stopped = story && story.status === "stopped";
    return `
      ${stopped ? `<p class="hint story-note">Historia detenida. Lo que ya se descargó sigue en tu carpeta.</p>` : ""}
      <p class="hint">Una escena por línea. En la escena 1 pon @avatar y @producto de tu biblioteca.</p>
      <div class="textarea-wrap">
        <textarea id="storyText" class="input" spellcheck="false" rows="7"
          placeholder="@avatar presenta el @producto en su cocina&#10;Abre la caja del @producto y sonríe a cámara">${esc(draft)}</textarea>
        <span id="storyCount" class="counter">${n} escena${n === 1 ? "" : "s"}</span>
      </div>
      <fieldset class="story-mode">
        <legend>Cómo empiezan las escenas 2, 3…</legend>
        ${CONTINUITY_OPTIONS.map((o) => `<label class="story-opt">
          <input type="radio" name="storyContinuity" value="${o.value}"${o.value === continuity ? " checked" : ""} />
          <span><b>${esc(o.title)}</b><small>${esc(o.hint)}</small></span>
        </label>`).join("")}
        <label id="storyKeepColorsRow" class="story-opt story-sub"${continuity === CONTINUITY.VIDEO ? "" : " hidden"}>
          <input type="checkbox" id="storyKeepColors"${keepColors ? " checked" : ""} />
          <span><b>Mantener colores entre escenas</b><small>Corrige automáticamente el color de cada escena para que no se vaya apagando o amarilleando.</small></span>
        </label>
      </fieldset>
      <p id="storyMsg" class="hint story-error" role="status">${esc(note)}</p>
      <button id="storyStart" class="btn btn-primary btn-block" type="button"><svg class="i"><use href="#i-play"/></svg>Empezar historia</button>
      <p class="hint">Hasta ${MAX_STORY_SCENES} escenas. La escena 1 hace foto y vídeo; cada paso pasa por tu OK.</p>`;
  }

  function bindEditor() {
    const ta = root.querySelector("#storyText");
    ta.addEventListener("input", () => {
      draft = ta.value;
      const n = parseScenes(draft).length;
      root.querySelector("#storyCount").textContent = `${n} escena${n === 1 ? "" : "s"}`;
    });
    for (const r of root.querySelectorAll('input[name="storyContinuity"]')) {
      r.addEventListener("change", () => {
        if (!r.checked) return;
        continuity = r.value;
        saveContinuity(continuity);
        const row = root.querySelector("#storyKeepColorsRow");
        if (row) row.hidden = continuity !== CONTINUITY.VIDEO;
      });
    }
    root.querySelector("#storyKeepColors")?.addEventListener("change", (e) => { keepColors = e.target.checked; saveKeepColors(keepColors); });
    const start = root.querySelector("#storyStart");
    if (start) start.onclick = async () => {
      if (!(await beforeGenerate())) return; // 0.6.2
      start.disabled = true;
      const r = await send({ type: MSG.STORY_START, text: draft, continuity, keepColors }).catch(() => ({ ok: false, error: "No se pudo empezar la historia." }));
      if (r?.ok) { say(""); viewIndex = null; editing = false; }
      else { say(r?.error || "No se pudo empezar la historia."); start.disabled = false; root.querySelector("#storyMsg").textContent = note; }
    };
  }

  // --- Revisión --------------------------------------------------------------------------------
  function stripHtml(s) {
    const shown = viewIndex ?? s.current;
    return `<div class="story-strip">` + s.scenes.map((sc, i) => {
      const done = sc.phase === "done";
      const now = i === s.current && s.status !== "done";
      const mark = done ? "✓" : now ? "●" : "○";
      const cls = ["story-th", done ? "done" : now ? "now" : "next", i === shown ? "sel" : ""].join(" ");
      const img = sc.photoKey && (done || now) ? `<img data-media="${esc(sc.photoKey)}" alt="">` : "";
      const tag = done || now ? "button" : "div";
      return `<${tag} class="${cls}"${tag === "button" ? ` type="button" data-scene="${i}" aria-label="Escena ${i + 1}"` : ""}>` +
        `<div class="story-media">${img}</div><b>${mark}</b><span>Esc. ${i + 1}</span></${tag}>`;
    }).join("") + `</div>`;
  }

  function progressHtml(s) {
    const p = progress(s);
    const left = s.status === "done" ? "" : `<span>~${p.minutesLeft} min restantes</span>`;
    return `<div class="story-prog"><span>${p.done} de ${p.total} vídeo${p.total === 1 ? "" : "s"} hechos</span>${left}</div>`;
  }

  function reviewHtml(s) {
    // Mirando una escena ya hecha: solo su vídeo y el texto.
    if (viewIndex != null && s.scenes[viewIndex]?.phase === "done") {
      const sc = s.scenes[viewIndex];
      return `${stripHtml(s)}${progressHtml(s)}
        <h3 class="story-title">Escena ${viewIndex + 1} · Vídeo aprobado</h3>
        ${sc.videoKey ? videoHtml(sc.videoKey) : `<div class="story-media story-big"></div>`}
        <p class="story-text">${esc(sc.text)}</p>
        <button class="btn btn-secondary btn-block" type="button" data-back>${s.status === "done" ? "Cerrar" : "← Volver a la escena actual"}</button>`;
    }
    const sc = s.scenes[s.current];
    const n = s.current + 1;
    const last = s.current >= s.scenes.length - 1;
    const working = s.status === "busy" || sc.phase === "photo" || sc.phase === "video" || sc.phase === "pending";
    // Toma continua (escena 2+): no hay foto; en vez de «Volver a la foto», «Editar texto» rehace el vídeo.
    const noPhoto = isContinuous(s, s.current);
    // Cambio de lugar/hora (@ nueva): la foto es la FINAL; el vídeo va del último fotograma a ella.
    const change = isChangeScene(s, s.current);
    const act = (a, label, cls = "btn-secondary") => `<button class="btn ${cls}" type="button" data-act="${a}">${label}</button>`;
    const videoSide = noPhoto ? act("editStart", "✎ Editar texto") : act("backToPhoto", "← Volver a la foto");
    let title, media = "", body = "";

    if (working && !sc.error) {
      title = `Escena ${n} · Generando…`;
      media = `<div class="story-media story-big story-wait"><span class="story-spin" aria-hidden="true"></span><span>${sc.phase === "video" || noPhoto ? "Haciendo el vídeo" : change ? "Haciendo la foto final" : "Haciendo la foto"}</span></div>`;
    } else if (sc.phase === "video-review" || sc.phase === "video") {
      title = `Escena ${n} · ${sc.videoKey ? "Vídeo listo, revísalo" : "El vídeo no se generó"}`;
      if (sc.videoKey) media = videoHtml(sc.videoKey);
      // Vídeo fallido: repetir o volver a la foto (otra foto / editar texto) sin gastar créditos.
      if (!sc.videoKey) body += act("retryVideo", "↻ Repetir vídeo (gasta créditos)", "btn-primary btn-block") +
        `<div class="story-two">${videoSide}</div>`;
      else body += act("approveVideo", last ? "✓ Terminar" : "✓ Seguir", "btn-primary btn-block") +
        `<div class="story-two">${act("retryVideo", "↻ Repetir vídeo (gasta créditos)")}${videoSide}</div>`;
    } else {
      title = `Escena ${n} · ${sc.photoKey ? (change ? "Foto final (cambio de lugar), revísala" : "Foto lista, revísala") : "La foto no se generó"}`;
      if (sc.photoKey) media = `<div class="story-media story-big"><img data-media="${esc(sc.photoKey)}" alt="Foto de la escena ${n}"></div>`;
      if (sc.photoKey && change) body += `<p class="hint">El vídeo irá del final de la escena anterior a esta foto, con una transición suave.</p>`;
      if (sc.photoKey) body += act("approvePhoto", "✓ Aprobar y hacer vídeo", "btn-primary btn-block");
      body += `<div class="story-two">${act("retryPhoto", "↻ Otra foto")}${act("editStart", "✎ Editar texto")}</div>`;
    }

    const alert = sc.error
      ? (s.pauseAction
        ? `<div class="alert alert-action" role="alert"><span class="alert-head">Acción necesaria</span><span>${esc(sc.error)}</span></div>`
        : `<div class="alert" role="alert">${esc(sc.error)}</div>`)
      : "";

    const text = editing && !working
      ? `<textarea id="storyEdit" class="input" rows="3" spellcheck="false">${esc(editDraft)}</textarea>
         <div class="story-two"><button class="btn btn-primary" type="button" data-act="editSave">Guardar</button><button class="btn btn-secondary" type="button" data-act="editCancel">Cancelar</button></div>`
      : `<p class="story-text">${esc(sc.text)}</p>`;
    if (editing && !working) body = "";

    return `${stripHtml(s)}${progressHtml(s)}
      <h3 class="story-title">${esc(title)}</h3>
      ${alert}${media}${text}${body}
      <p id="storyMsg" class="hint story-error" role="status">${esc(note)}</p>
      <button class="story-stop" type="button" data-act="stop">Detener la historia</button>`;
  }

  function doneHtml(s) {
    const p = progress(s);
    return `${stripHtml(s)}
      <h3 class="story-title">Historia terminada · ${p.done} vídeo${p.done === 1 ? "" : "s"} en tu carpeta</h3>
      <p id="storyMsg" class="hint story-error" role="status">${esc(note)}</p>
      <button class="btn btn-primary btn-block" type="button" data-act="clear">Nueva historia</button>`;
  }

  async function runAction(btn) {
    const a = btn.dataset.act;
    const s = story;
    if (!s) return;
    if (a === "editStart") { editing = true; editDraft = s.scenes[s.current].text; lastSig = null; render(s, true); root.querySelector("#storyEdit")?.focus(); return; }
    if (a === "editCancel") { editing = false; lastSig = null; render(s, true); return; }
    if (a === "stop" && !confirm("¿Detener la historia? No se podrá continuar donde la dejaste.")) return;
    if (GENERATING_ACTIONS.has(a) && !(await beforeGenerate())) return; // 0.6.2
    for (const b of root.querySelectorAll("button")) b.disabled = true; // sin doble envío
    let msg;
    if (a === "editSave") {
      const text = (root.querySelector("#storyEdit")?.value || "").replace(/\s+/g, " ").trim();
      if (!text) { say("Escribe el texto de la escena."); lastSig = null; render(s, true); return; }
      msg = { type: MSG.STORY_ACTION, action: "editText", index: s.current, text };
    } else {
      msg = { type: MSG.STORY_ACTION, action: a };
    }
    const r = await send(msg).catch(() => ({ ok: false, error: "No se pudo enviar la orden." }));
    if (r?.ok) { say(""); if (a === "editSave" || a === "approveVideo" || a === "backToPhoto") editing = false; if (a === "clear") { draft = ""; viewIndex = null; } }
    else say(r?.error || "No se pudo hacer.");
    // Si el estado no cambió (o falló) los botones seguirían apagados: se repinta para reactivarlos.
    if (root.querySelector("button:disabled")) { lastSig = null; render(story, true); }
  }

  function bindReview() {
    for (const b of root.querySelectorAll("[data-act]")) b.onclick = () => runAction(b);
    for (const b of root.querySelectorAll("[data-scene]")) {
      b.onclick = () => {
        const i = Number(b.dataset.scene);
        viewIndex = story.scenes[i]?.phase === "done" ? i : null;
        lastSig = null;
        render(story, true);
      };
    }
    root.querySelector("[data-back]")?.addEventListener("click", () => { viewIndex = null; lastSig = null; render(story, true); });
  }

  // `force`: repintar aunque nada haya cambiado.
  function render(s, force = false) {
    story = s || null;
    const active = isActive(story);
    if (!active) { viewIndex = viewIndex != null && story?.status === "done" ? viewIndex : null; editing = false; }
    const sig = JSON.stringify([story, viewIndex, editing, note, active ? 1 : story?.status === "done" ? 2 : 0]);
    if (!force && sig === lastSig) return;
    // Escribiendo en el editor: no se pisa el texto.
    const typing = document.activeElement && root.contains(document.activeElement) && document.activeElement.tagName === "TEXTAREA";
    if (!force && typing && !story) return;
    lastSig = sig;

    if (!story || story.status === "stopped") { paint(editorHtml()); bindEditor(); return; }
    if (story.status === "done") { paint(viewIndex != null ? reviewHtml(story) : doneHtml(story)); bindReview(); return; }
    paint(reviewHtml(story));
    bindReview();
  }

  // Al abrir el panel: pide la historia vigente (puede haber una en marcha de antes).
  send({ type: MSG.STORY_GET }).then((r) => render(r?.story ?? null)).catch(() => render(null));
  render(null);

  return { render: (s) => render(s ?? null), refresh: () => render(story, true) };
}
