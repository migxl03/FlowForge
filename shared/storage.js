import { DEFAULT_SETTINGS } from "./messages.js";

// Capa de storage. Recibe un "area" con get/set estilo chrome.storage.local,
// para poder inyectar un fake en los tests.

const KEY = "flowAutomatorState";
const STATE_VERSION = 2;
const STATUSES = new Set(["pending", "running", "done", "error"]);
const MEDIA = new Set(["image", "video"]);
const INITIAL = {
  schemaVersion: STATE_VERSION,
  queue: [],
  isRunning: false,
  currentId: null,
  settings: DEFAULT_SETTINGS,
  history: [],
};

// Un estado guardado por una versión vieja (o corrupto) no debe romper el service worker.
// Se normaliza al leer: la cola queda con ítems válidos y los ajustes con sus defaults.
function normalizeItem(raw) {
  if (!raw || typeof raw !== "object") return null;
  const prompt = typeof raw.prompt === "string" ? raw.prompt : String(raw.prompt ?? "");
  if (!prompt.trim()) return null;
  const id = typeof raw.id === "string" && raw.id ? raw.id : crypto.randomUUID();
  const media = MEDIA.has(raw.media) ? raw.media : "image";
  const status = STATUSES.has(raw.status) ? raw.status : "pending";
  const attempts = Number.isFinite(raw.attempts) && raw.attempts >= 0 ? Math.floor(raw.attempts) : 0;
  const refs = Array.isArray(raw.refs)
    ? raw.refs.filter((r) => r && typeof r === "object" && typeof r.refId === "string" && typeof r.tag === "string")
    : [];
  return {
    ...raw,
    id,
    prompt,
    media,
    status,
    attempts,
    refs,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now(),
  };
}

function normalizeSettings(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const settings = { ...DEFAULT_SETTINGS, ...src };
  for (const key of ["maxTimePerGeneration", "maxTimeVideo", "maxRetries", "delayBetween", "batchSize", "batchPauseSec"]) {
    if (!Number.isFinite(settings[key]) || settings[key] < 0) settings[key] = DEFAULT_SETTINGS[key];
  }
  settings.batchSize = Math.max(1, Math.floor(settings.batchSize));
  if (!["image", "video"].includes(settings.mode)) settings.mode = DEFAULT_SETTINGS.mode;
  if (typeof settings.downloadFolder !== "string" || !settings.downloadFolder.trim()) {
    settings.downloadFolder = DEFAULT_SETTINGS.downloadFolder;
  }
  if (typeof settings.model !== "string" || !settings.model) settings.model = DEFAULT_SETTINGS.model;
  if (typeof settings.videoModel !== "string" || !settings.videoModel) settings.videoModel = DEFAULT_SETTINGS.videoModel;
  if (typeof settings.compoundSeparator !== "string") settings.compoundSeparator = DEFAULT_SETTINGS.compoundSeparator;
  for (const key of ["runInBackground", "compoundPrompts"]) {
    if (typeof settings[key] !== "boolean") settings[key] = DEFAULT_SETTINGS[key];
  }
  return settings;
}

export function normalizeState(stored) {
  const src = stored && typeof stored === "object" ? stored : {};
  const queue = Array.isArray(src.queue) ? src.queue.map(normalizeItem).filter(Boolean) : [];
  return {
    ...INITIAL,
    ...src,
    schemaVersion: STATE_VERSION,
    queue,
    isRunning: src.isRunning === true,
    currentId: typeof src.currentId === "string" ? src.currentId : null,
    settings: normalizeSettings(src.settings),
    history: Array.isArray(src.history) ? src.history.slice(-100) : [],
  };
}

export function makeStore(area) {
  // Los cambios se aplican en fila: leer-mezclar-guardar de dos llamadas a la vez se pisaba
  // (p. ej. el Stop del usuario se perdía porque el bucle guardaba justo después con el estado viejo).
  let chain = Promise.resolve();
  return {
    async getState() {
      const all = await area.get(KEY);
      return normalizeState(all?.[KEY]);
    },
    setState(patch) {
      return this.update(() => patch);
    },
    // Cambio calculado sobre el estado ACTUAL, dentro de la fila: fn(estado) -> parche. Para la
    // cola: leerla antes y guardarla después podía pisar lo que otro guardó entre medias (prompts
    // añadidos durante el lote que se perdían, un hecho que volvía a "generando").
    update(fn) {
      const run = chain.then(async () => {
        const current = await this.getState();
        const next = normalizeState({ ...current, ...(await fn(current)) });
        await area.set({ [KEY]: next });
        return next;
      });
      chain = run.catch(() => {}); // un fallo no bloquea los siguientes
      return run;
    },
  };
}
