// Utilidades puras para nombrar y organizar las descargas.

export function slugifyPrompt(prompt, maxLen = 40) {
  const text = String(prompt ?? "").trim();
  if (!text) return "";
  return text
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, maxLen)
    .replace(/-+$/g, "");
}

// Fecha LOCAL del ordenador (la carpeta del día debe coincidir con el día del usuario;
// con UTC, en Perú los archivos de las 19:00 en adelante caían en la carpeta de mañana).
// Ojo: el límite diario sí va en UTC (utcDay en backend.js), porque se guarda en el almacenamiento local.
export function todayStr(date = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

// Limpia un nombre para que sea válido como archivo en Windows/macOS/Linux,
// conservando espacios y mayúsculas (queremos "SCENE 1" tal cual). Reemplaza los
// caracteres ilegales (< > : " / \ | ? * y de control) por espacio, colapsa
// espacios y recorta. Si queda vacío, devuelve "imagen".
export function sanitizeName(name, maxLen = 100) {
  const clean = String(name)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, maxLen)
    .replace(/[. ]+$/, ""); // el recorte puede dejar un punto o espacio final (Windows no lo admite)
  if (!clean) return "imagen";
  return isReservedName(clean) ? clean + "_" : clean;
}

// Nombres que Windows no admite como archivo ni carpeta (CON, NUL, COM1…), con o sin extensión.
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
export function isReservedName(name) {
  return RESERVED.test(String(name ?? "").trim());
}

// Una carpeta de la ruta, válida para chrome.downloads (que rechaza SIEMPRE rutas absolutas,
// ".." y caracteres prohibidos con "Invalid filename"). "" si no aporta nada.
function cleanFolderSegment(segment) {
  const s = String(segment)
    .trim()
    .replace(/^[a-z]:$/i, "") // unidad de Windows ("C:")
    .replace(/[<>:"|?*\u0000-\u001f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "");
  if (!s || isReservedName(s)) return "";
  return s;
}

// `item` puede ser { name, prompt } o un string (se trata como prompt).
// Con nombre: se usa VERBATIM (saneado). Sin nombre: índice + slug del prompt.
// Vídeo: subcarpeta `videos/` y prefijo `video_` (solo en nombres automáticos).
// sequentialIndex: si se usa renombrado secuencial, este es el número 1..N
export function buildFilename(folder, dateStr, index, item, ext = "png", media = "image", sequentialIndex = null) {
  folder = normalizeFolder(folder);
  const obj = item && typeof item === "object" ? item : { prompt: item };
  const video = media === "video";
  const num = String(sequentialIndex ?? index).padStart(3, "0");
  const base = obj.name ? sanitizeName(obj.name) : `${video ? "video_" : ""}${num}_${slugifyPrompt(obj.prompt)}`;
  const dir = video ? `${folder}/${dateStr}/videos` : `${folder}/${dateStr}`;
  return `${dir}/${base}.${ext}`;
}

// Carpeta de descarga tal como la escribe el usuario: sin barras al principio/final ni
// dobles (con "FlowAutomator/" la numeración volvía a 001 y la ruta llevaba "//").
// También se limpia cada carpeta: sin unidad ("C:"), sin "."/"..", sin caracteres prohibidos
// ni nombres reservados (con una ruta así Chrome rechazaba todas las descargas).
// Una ruta completa de Windows ("C:\Users\Ana\Pictures\Flow") no se puede usar (Chrome solo
// guarda dentro de Descargas): se usa su última carpeta ("Flow").
export function normalizeFolder(folder) {
  const raw = String(folder || "").replace(/\\/g, "/").trim();
  const parts = raw.split("/").map(cleanFolderSegment).filter(Boolean);
  const f = /^[a-z]:/i.test(raw) ? parts.slice(-1).join("/") : parts.join("/");
  return f || "FlowAutomator";
}

// Rutas de las descargas cuyo archivo SIGUE en el disco (o se está bajando): la
// numeración mira lo que hay de verdad en la carpeta. Si se vacía, vuelve a 001.
// `items` son los DownloadItem de chrome.downloads.search.
export function existingDownloadPaths(items) {
  return (items || [])
    .filter((d) => d && d.filename && d.exists !== false && d.state !== "interrupted")
    .map((d) => d.filename);
}

// Siguiente número para nombres automáticos según los archivos que hay HOY en la
// carpeta del día. `paths` son rutas absolutas (con \ o /) de archivos existentes.
// Imagen: "NNN_…" en <folder>/<fecha>/; vídeo: "video_NNN_…" en <folder>/<fecha>/videos/.
export function nextIndex(paths, folder, dateStr, media = "image") {
  folder = normalizeFolder(folder);
  const video = media === "video";
  const dir = `/${folder}/${dateStr}/${video ? "videos/" : ""}`.toLowerCase();
  const re = video ? /^video_(\d+)_/ : /^(\d+)_/;
  let max = 0;
  for (const p of paths) {
    const norm = String(p).replace(/\\/g, "/");
    const slash = norm.lastIndexOf("/");
    if (!norm.slice(0, slash + 1).toLowerCase().endsWith(dir)) continue;
    const m = norm.slice(slash + 1).match(re);
    if (m) max = Math.max(max, parseInt(m[1], 10));
  }
  return max + 1;
}
