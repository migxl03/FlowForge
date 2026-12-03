// Validación y fusión de la configuración local. Todo puro y testeable.
// Regla: cualquier valor guardado con tipo o rango incorrecto se IGNORA (se usa el
// default de esa clave), así una configuración local inválida nunca rompe la extensión.
import { DEFAULT_CONFIG } from "./default-config.js";

const KNOWN_SELECTORS = new Set(
  Object.keys(DEFAULT_CONFIG.selectors).filter((k) => typeof DEFAULT_CONFIG.selectors[k] === "string")
);
const KNOWN_TIMINGS = new Set(Object.keys(DEFAULT_CONFIG.timings));

const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const okStr = (v, max) => typeof v === "string" && v.trim() !== "" && v.length <= max;
// Nombres de modelo: sin < > " & (se muestran en un desplegable).
const okList = (v) => Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every((s) => okStr(s, 80) && !/[<>"&]/.test(s));

// Solo claves conocidas y con tipo/rango correcto; lo demás se descarta.
export function sanitizeConfig(raw) {
  if (!isObj(raw)) return {};
  const out = {};
  if (typeof raw.min_supported_version === "string" && /^\d+\.\d+\.\d+$/.test(raw.min_supported_version)) {
    out.min_supported_version = raw.min_supported_version;
  }
  if (isObj(raw.selectors)) {
    const sel = {};
    // Solo selectores que ya existen en la extensión (no se inventan claves nuevas).
    for (const [k, v] of Object.entries(raw.selectors)) {
      if (KNOWN_SELECTORS.has(k) && okStr(v, 300)) sel[k] = v;
    }
    if (Object.keys(sel).length) out.selectors = sel;
  }
  if (isObj(raw.timings)) {
    const t = {};
    for (const [k, v] of Object.entries(raw.timings)) {
      if (KNOWN_TIMINGS.has(k) && Number.isInteger(v) && v >= 500 && v <= 600000) t[k] = v;
    }
    if (Object.keys(t).length) out.timings = t;
  }
  for (const k of ["models", "videoModels", "videoModelsWithOptions"]) if (okList(raw[k])) out[k] = [...raw[k]];
  if (okStr(raw.imageModelMarker, 80)) out.imageModelMarker = raw.imageModelMarker;
  // 0.6.2: tiempos del aviso de actividad inusual (minutos de la 1.ª y 2.ª vez; desde day_after, hasta mañana).
  const fb = raw.flow_brake;
  const okMin = (v) => Number.isInteger(v) && v >= 5 && v <= 1440;
  if (isObj(fb) && Array.isArray(fb.wait_min) && fb.wait_min.length === 2 && fb.wait_min.every(okMin) &&
    Number.isInteger(fb.day_after) && fb.day_after >= 2 && fb.day_after <= 10) {
    out.flow_brake = { wait_min: [...fb.wait_min], day_after: fb.day_after };
  }
  return out;
}

// La fuente guardada manda, completando cada sección
// desde los defaults. Una remota vacía o inválida cae a la cacheada.
export function mergeConfig(remote, cached, defaults) {
  const r = sanitizeConfig(remote);
  const src = Object.keys(r).length ? r : sanitizeConfig(cached);
  return {
    ...defaults,
    ...src,
    selectors: { ...defaults.selectors, ...(src.selectors || {}) },
    timings: { ...defaults.timings, ...(src.timings || {}) },
  };
}

// Valor de un select que sigue existiendo en la lista (p. ej. el modelo guardado por el
// usuario tras renombrarse en la configuración guardada): el guardado, o el preferido, o el primero.
export function pickValid(value, list, preferred) {
  if (list.includes(value)) return value;
  return list.includes(preferred) ? preferred : list[0];
}
