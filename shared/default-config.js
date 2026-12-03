// Configuración predeterminada incluida en la edición personal; no se descarga configuración remota.
import { SELECTORS } from "../content/selectors.js";
import { MODELS, VIDEO_MODELS, OMNI_MODEL, OMNI_12_MODEL } from "./flow-options.js";

export const TIMING_DEFAULTS = {
  overlayReadyMs: 5000,  // esperar el overlay de ajustes
  buttonEnableMs: 8000,  // esperar que se active "Generar"
  gridUrlMs: 15000,      // esperar la imagen firmada en el grid
  videoTileMs: 15000,    // esperar la tarjeta del vídeo terminado
  signedVideoMs: 10000,  // esperar el <video> firmado tras el hover
};

export const DEFAULT_CONFIG = {
  min_supported_version: "0.3.0",
  selectors: { ...SELECTORS },
  timings: { ...TIMING_DEFAULTS },
  models: [...MODELS],
  videoModels: [...VIDEO_MODELS],
  videoModelsWithOptions: [OMNI_MODEL, OMNI_12_MODEL],
  imageModelMarker: "Nano Banana",
};
