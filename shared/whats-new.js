// Cartel de novedades al abrir el panel: sale una vez por versión de novedades (instalación nueva o
// actualización) y se guarda como visto al pulsar «Empezar». Subir WHATS_NEW_VERSION cuando haya
// un cartel nuevo; las versiones sin novedades nuevas no lo vuelven a mostrar.
export const WHATS_NEW_VERSION = "0.8.26";
export const WHATS_NEW_KEY = "faWhatsNewSeen";

export function shouldShowWhatsNew(seenVersion) {
  return seenVersion !== WHATS_NEW_VERSION;
}
