// Se inyecta en el MUNDO de la página (no el aislado del content script) para
// poder interceptar los XHR/fetch reales de Flow. Cuando una respuesta de
// batchexecute contiene la URL de una imagen recién generada, la reenvía al
// content script por window.postMessage. Esa es la señal fiable de "generación
// terminada" + la URL de descarga directa, independiente de cómo se renderice
// la cuadrícula (que además no se actualiza con la pestaña en segundo plano).
//
// IMPORTANTE (depurado 2026-09-19): Flow usa DOS esquemas de URL de imagen:
//   - Generación FRESCA:  https://flow-content.google/image/<uuid>?<firma>
//                         (pública y firmada; fetch/download 200 sin cookies).
//   - Listado al recargar: https://lh3.googleusercontent.com/asb/<token>
//                          (o https://flow.google.com/asb/<token>).
// Detectamos AMBOS. La detección vieja miraba solo flow-content y luego el agente
// esperaba una URL /asb del grid que nunca llegaba para imágenes frescas → timeout
// ("demora y no descarga"). Ahora devolvemos directamente la URL descargable.
(() => {
  // Versión del hook: al actualizar la extensión sin recargar la pestaña, el hook
  // viejo sigue vivo en la página. Si solo comprobáramos "ya hay hook", el nuevo
  // (p. ej. el que reconoce vídeos) nunca se instalaría. Subir al cambiar la detección.
  const HOOK_VERSION = 4; // 4: XHR load una sola vez + fetch con Request/URL (2026-12)
  // El content script vive en el mundo aislado y no ve window.__flowAutomatorHooked.
  // Dejamos la versión instalada en <html> (mismo nombre en flow-agent.js, DIAGNOSE).
  const HOOK_ATTR = "data-flowforge-hook";
  const markHook = (version) => {
    try { document.documentElement?.setAttribute(HOOK_ATTR, String(version)); } catch (e) {}
  };
  const installed = Number(window.__flowAutomatorHooked) || 0;
  if (installed >= HOOK_VERSION) {
    // Hook vivo de una carga anterior de la extensión: solo refrescamos la marca del DOM.
    markHook(installed);
    return;
  }

  // batchexecute trae JSON dentro de JSON: la URL del vídeo llega con escapes DOBLES
  // (\u0026). Un solo nivel la cortaba en «?Expires» (sin firma, 403). Se repite hasta
  // que no cambie. Igual que deepUnescape de shared/flow-options.js (mantener iguales).
  const unescapeJson = (text) => {
    let out = String(text || "");
    let prev;
    do {
      prev = out;
      out = out.replace(/\\\\/g, "\\").replace(/\\u003d/gi, "=").replace(/\\u0026/gi, "&").replace(/\\\//g, "/");
    } while (out !== prev);
    return out;
  };

  // Resultado recién generado (imagen o vídeo; firmado solo por Expires).
  const FLOW_CONTENT_RE = /https:\/\/flow-content\.google\/(?:image|video)\/[^\s"\\]+/g;
  // Imagen del listado (servida por el CDN de Google).
  const ASB_RE =
    /https:\/\/(?:lh3\.googleusercontent\.com|flow\.google\.com)\/asb\/[A-Za-z0-9_-]+(?:=[A-Za-z0-9-]+)?/g;

  // Dedupe por identificador estable de la imagen: uuid para flow-content, token
  // para /asb. Así, tras generar, solo se emite la imagen NUEVA aunque Flow
  // reenvíe el listado completo del proyecto.
  const seen = new Set();
  const keyOf = (url) => {
    let m = url.match(/flow-content\.google\/(image|video)\/([0-9a-f-]{36})/i);
    if (m) return "fc:" + m[1] + ":" + m[2]; // la miniatura y el vídeo comparten uuid
    m = url.match(/\/asb\/([A-Za-z0-9_-]+)/);
    if (m) return "asb:" + m[1];
    return url;
  };

  function emit(url) {
    const k = keyOf(url);
    if (seen.has(k)) return;
    seen.add(k);
    window.postMessage({ __flowAutomator: true, url }, "*");
  }

  function scan(text) {
    if (!text) return;
    const un = unescapeJson(text);
    const fc = un.match(FLOW_CONTENT_RE);
    if (fc) for (const u of fc) emit(u);
    const asb = un.match(ASB_RE);
    if (asb) for (const u of asb) emit(u);
  }

  // Hook XHR (Flow usa XHR para batchexecute).
  const open = XMLHttpRequest.prototype.open;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__fa_url = url;
    return open.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (!this.__fa_loadHooked) {
      this.__fa_loadHooked = true;
      this.addEventListener("load", () => {
        try {
          const u = this.__fa_url || "";
          if (typeof u === "string" && u.includes("batchexecute")) scan(this.responseText || "");
        } catch (e) {}
      }, { once: true });
    }
    return send.apply(this, args);
  };

  // Hook fetch por si Flow lo usa en alguna ruta. Normaliza Request/URL/string.
  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const resp = await origFetch.apply(this, args);
    try {
      const raw = args[0] instanceof Request ? args[0].url : args[0]?.href ?? args[0];
      const url = String(raw ?? "");
      if (url.includes("batchexecute")) {
        resp.clone().text().then(scan).catch(() => {});
      }
    } catch (e) {}
    return resp;
  };

  window.__flowAutomatorHooked = HOOK_VERSION;
  markHook(HOOK_VERSION);
  console.log("[FlowForge] page-hook instalado (intercepta generación)");
})();
