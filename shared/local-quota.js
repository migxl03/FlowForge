// Contadores locales de la edición personal. No realiza peticiones de red.
import { DAILY_LIMIT, FRAME_VIDEO_DAILY_LIMIT } from "./personal-limits.js";
const KEY = "faPersonalUsage";
const DEFAULT_IMAGE_LIMIT = DAILY_LIMIT;
const DEFAULT_FRAME_LIMIT = FRAME_VIDEO_DAILY_LIMIT;
export const utcDay = (nowMs = Date.now()) => new Date(nowMs).toISOString().slice(0, 10);

// Todas las operaciones pasan por el mismo turno. Antes, dos reservas simultáneas leían el
// mismo contador y una pisaba a la otra (se podía superar el límite local).
let chain = Promise.resolve();
function locked(fn) {
  const run = chain.then(fn);
  chain = run.catch(() => {});
  return run;
}

async function read() {
  const row = await chrome.storage.local.get(KEY);
  const day = utcDay();
  const data = row?.[KEY];
  if (!data || data.day !== day || typeof data !== "object") {
    const fresh = { day, images: 0, frames: 0, reservations: {} };
    await chrome.storage.local.set({ [KEY]: fresh });
    return fresh;
  }
  return {
    day,
    images: Number.isFinite(data.images) && data.images >= 0 ? Math.floor(data.images) : 0,
    frames: Number.isFinite(data.frames) && data.frames >= 0 ? Math.floor(data.frames) : 0,
    reservations: data.reservations && typeof data.reservations === "object" ? data.reservations : {},
  };
}

async function write(data) {
  await chrome.storage.local.set({ [KEY]: data });
}

function reserve(kind, limit) {
  return locked(async () => {
    const data = await read();
    const field = kind === "frame" ? "frames" : "images";
    const max = Number.isFinite(limit) && limit > 0
      ? limit
      : (kind === "frame" ? DEFAULT_FRAME_LIMIT : DEFAULT_IMAGE_LIMIT);
    if (data[field] >= max) return { allowed: false, remaining: 0, reservation_id: null };
    data[field]++;
    const id = `local-${Date.now()}-${crypto.randomUUID()}`;
    data.reservations[id] = field;
    await write(data);
    return { allowed: true, remaining: Math.max(0, max - data[field]), reservation_id: id };
  });
}

export async function reserveGeneration(_token, limit = DEFAULT_IMAGE_LIMIT) {
  return reserve("image", limit);
}

export async function reserveFrameGeneration(_token, limit = DEFAULT_FRAME_LIMIT) {
  return reserve("frame", limit);
}

export async function refundGeneration(_token, id) {
  if (!id) return false;
  return locked(async () => {
    const data = await read();
    const field = data.reservations[id];
    if (!field) return false;
    data[field] = Math.max(0, data[field] - 1);
    delete data.reservations[id];
    await write(data);
    return true;
  });
}

export async function getUsageToday() {
  return locked(async () => (await read()).images);
}

export async function getFrameUsageToday() {
  return locked(async () => (await read()).frames);
}

export function serverErrorMessage(prefix, e) {
  return `${prefix}: ${e?.message || e}`;
}
