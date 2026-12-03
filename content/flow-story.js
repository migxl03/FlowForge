// Historia (006): bajar un vídeo/imagen de Flow y sacar el último fotograma de un vídeo.
import { lastFrameTime } from "../shared/story.js";

const FRAME_TIMEOUT_MS = 20000;

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error("lectura-fallida"));
    r.readAsDataURL(blob);
  });
}

// Credenciales por defecto (same-origin): la URL firmada no necesita cookies (Fase 0) y
// «include» rompe CORS si el servidor responde Access-Control-Allow-Origin: *.
export async function fetchBlob(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error("descarga-http-" + res.status);
  return res.blob();
}

export async function fetchAsDataUrl(url) {
  return blobToDataUrl(await fetchBlob(url));
}

function once(el, ev) {
  return new Promise((resolve, reject) => {
    const ok = () => { el.removeEventListener("error", bad); resolve(); };
    const bad = () => { el.removeEventListener(ev, ok); reject(new Error("video-no-carga")); };
    el.addEventListener(ev, ok, { once: true });
    el.addEventListener("error", bad, { once: true });
  });
}

const nextFrames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

// Último fotograma del vídeo (blob) como data URL JPEG. El <video> debe estar en el DOM y tener
// «loadeddata», si no el canvas sale negro.
export async function lastFrameDataUrl(blob) {
  const objUrl = URL.createObjectURL(blob);
  const video = document.createElement("video");
  video.muted = true;
  video.playsInline = true;
  video.preload = "auto";
  video.style.cssText = "position:fixed;left:-9999px;top:0;width:10px;opacity:0;pointer-events:none";
  let timer;
  try {
    const work = (async () => {
      video.src = objUrl;
      document.body.appendChild(video);
      await once(video, "loadeddata");
      video.currentTime = lastFrameTime(video.duration);
      await once(video, "seeked");
      await nextFrames();
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
      const out = await new Promise((res) => canvas.toBlob(res, "image/jpeg", 0.95));
      if (!out) throw new Error("fotograma-vacio");
      return blobToDataUrl(out);
    })();
    const timeout = new Promise((_, rej) => {
      timer = setTimeout(() => rej(new Error("timeout-fotograma")), FRAME_TIMEOUT_MS);
    });
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
    video.remove();
    URL.revokeObjectURL(objUrl);
  }
}

// Baja el medio una sola vez; si withFrame, saca también el último fotograma.
export async function storyMedia(url, withFrame) {
  try {
    const blob = await fetchBlob(url);
    const mediaDataUrl = await blobToDataUrl(blob);
    const frameDataUrl = withFrame ? await lastFrameDataUrl(blob) : null;
    return { ok: true, mediaDataUrl, frameDataUrl };
  } catch (e) {
    return { ok: false, error: e?.message || String(e) };
  }
}
