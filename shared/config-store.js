// Configuración exclusivamente local. No consulta Supabase ni servicios remotos.
import { mergeConfig } from "./config-model.js";
import { DEFAULT_CONFIG } from "./default-config.js";
const KEY = "faConfigPersonal";
export async function loadConfig(area) {
  const row = await area.get(KEY).catch(() => ({}));
  return { config: mergeConfig(null, row?.[KEY] || null, DEFAULT_CONFIG), status: { paused: false, message: "" }, config_version: "personal" };
}
export async function freshConfig(area) { return loadConfig(area); }
export function normalizeStatus() { return { paused: false, message: "" }; }
