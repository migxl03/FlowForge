// Content script clásico (sin imports). Su único trabajo es cargar el módulo
// real por import() dinámico. Necesario porque los content scripts declarados
// en el manifest NO soportan "type": module; los import estáticos fallarían con
// "Cannot use import statement outside a module".
//
// Idempotente: el background reinyecta este archivo cuando una pestaña antigua
// no responde. Sin el guard, cada inyección redeclaraba `agentUrl` y rompía la
// pestaña con "Identifier 'agentUrl' has already been declared".
(() => {
  const GUARD = "__flowForgeLoaderState";
  if (window[GUARD] === "loading" || window[GUARD] === "ready") return;
  window[GUARD] = "loading";

  const agentUrl = chrome.runtime.getURL("content/flow-agent.js");
  import(agentUrl)
    .then(() => {
      window[GUARD] = "ready";
      chrome.runtime.sendMessage({ type: "CONTENT_SCRIPT_READY" }).catch(() => {});
    })
    .catch((error) => {
      window[GUARD] = "error"; // permite reintentar en una inyección posterior
      console.error("[FlowForge] no se pudo cargar flow-agent:", error);
    });
})();
