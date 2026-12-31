# FlowForge 0.8.27

Extensión de Chrome (Manifest V3) para automatizar lotes de imágenes y vídeos en Google Flow: cola persistente, referencias con etiquetas, Foto→Vídeo, Historia, pausas anti-límites y descargas ordenadas.

> Uso personal. No amplía las cuotas de Google Flow ni evita sus límites. Requiere una cuenta con acceso a Flow y aceptar sus términos.

## Descargar e instalar en un clic

**[Descargar FlowForge 0.8.27 (ZIP)](https://github.com/migxl03/FlowForge/releases/download/v0.8.27/FlowForge-0.8.27.zip)** · [Última versión publicada](https://github.com/migxl03/FlowForge/releases/latest) · [Notas de la versión](https://github.com/migxl03/FlowForge/releases/tag/v0.8.27)

1. Descarga el ZIP con el botón anterior y descomprímelo (dentro verás la carpeta `flowforge` con `manifest.json`).
2. Abre `chrome://extensions` en Chrome.
3. Activa **Modo de desarrollador** y pulsa **Cargar descomprimida**.
4. Elige la carpeta `flowforge` descomprimida (la que contiene `manifest.json`).
5. Abre o recarga `https://flow.google.com` y abre el panel lateral de FlowForge.

Si ya tenías FlowForge instalada, sustituye los archivos por los de la nueva carpeta (o vuelve a cargar la carpeta) y pulsa el botón de recargar en `chrome://extensions`; la cola, las referencias, las historias y los ajustes se conservan en tu perfil de Chrome. Tras actualizar, recarga la pestaña de Flow con F5.

También puedes cargar directamente esta carpeta del repositorio si has clonado el código fuente.

Permisos: `storage`, `unlimitedStorage`, `downloads`, `scripting`, `sidePanel`, `debugger` y `alarms`; host único `https://flow.google.com/*`. El permiso `debugger` es necesario para emitir clics/teclas reales (`isTrusted`) que Flow exige para generar.

## Novedades 0.8.27: diagnóstico fiable también sin lote en marcha

- **Diagnóstico sin lote.** El botón «Diagnóstico» consulta la pestaña de Flow activa aunque no haya un lote en marcha y muestra la sección «Content Script» (compositor, ajustes, overlays, etc.) en lugar de decir «NO CONECTADO» cuando el ping ya respondía.
- **Estado real de la conexión.** El resumen distingue «conectado (tab …, sin lote en marcha)» de «sin respuesta (tab …)» y muestra el error concreto si el content script no contesta.
- **Versión real del hook de red.** `page-hook.js` deja su versión en `<html data-flowforge-hook="…">`; el diagnóstico la lee desde el mundo aislado y deja de mostrar `0` cuando el hook está instalado (por ejemplo, `4`).
- **Pings más claros.** Las líneas de ping se muestran como `Ping tab <id>: OK/FALLO`.

Sin cambios en la generación ni en los selectores de Flow.

## Novedades 0.8.26: compatible con el nuevo compositor de Flow (diciembre 2026)

Google Flow cambió su interfaz a un compositor centrado en el agente y a un panel de ajustes nuevo. FlowForge 0.8.26 detecta la superficie real y se adapta sin gastar créditos a ciegas:

- **Comandos directos `/image`, `/video` y `/animate`.** En el compositor agent-centric la extensión escribe `/` con una tecla de confianza, elige la opción correcta, monta el chip del comando y comprueba que el botón de ajustes queda visible antes de tocar nada. Si el chip no aparece o no coincide, se limpia el intento y se devuelve un error claro (`comando-directo-fallo`).
- **Recuperación del modo agente.** Si está abierto el panel de agente (`flow-agent-panel`), lo cierra una sola vez con su botón `right_panel_close`/`close` (nunca el cierre de una referencia adjunta); después apaga el interruptor «Agente»/«Flow agent» (`agent-mode-chip` o el `switch` dentro de `flow-agent-mode-switch`). Si el panel sigue abierto, hay cierres ambiguos o el interruptor no se apaga, el lote se detiene con `modo-agente-activo` y no se genera nada.
- **Panel de ajustes migrado.** Reconoce el panel nuevo (`flow-prompt-box-settings`): menú de modelo, desplegable de relación de aspecto (comparando por ligadura y token entero, sin confundir `16:9` con `9:16`), radios de resolución y cantidad, y barra de duración con validación de rango (Omni 1.2: 3–15 s) sin recortar en silencio.
- **Cierre estricto del panel.** Hasta dos `Escape` de confianza comprobando que no queda ningún overlay bloqueante; si sigue abierto, error `ajustes-no-cerrados` y nunca se pulsa Generar.
- **Subida de referencias en el popover «+».** Usa el `input[type=file]` oculto de `flow-add-menu-popover-content` y el botón `sidebar-upload-btn` sin abrir el diálogo nativo, con caché por proyecto y sin tocar los botones del nav-rail lateral.
- **Fotogramas en `/animate`.** Las ranuras Iniciar/Fin pueden ser `button.empty-chip` o `button.chip-container`; se eligen con el selector de activos vivo y el botón «Agregar a la instrucción» cuando hace falta, conservando el prompt.
- **Modo clásico conservado.** Los selectores antiguos (`mat-button-toggle-button`, menús `mat-mdc-menu-item`) siguen funcionando y se prueban en el mismo conjunto de QA.
- **Diagnóstico ampliado.** El botón «Diagnóstico» del panel muestra compositor detectado, modo agente, panel de ajustes, chip directo y overlays bloqueantes.
- **Fallar cerrado.** Ante una interfaz desconocida o solo-agente se devuelve `interfaz-flow-desconocida`; si un modelo no existe o es ambiguo, `modelo-no-disponible`/`modelo-ambiguo`; si el panel de modelo está oculto, `modelo-campo-oculto`; si una duración no se aplica, `duracion-no-aplicada`. En todos esos casos no se pulsa Generar.

## Verificación y pruebas

Requiere Node.js 20 o superior (probado con Node 26). No hay dependencias externas.

```powershell
npm run verify       # sintaxis, imports, manifest MV3, HTML/IDs, versión y restos obsoletos
npm test             # pruebas unitarias de módulos puros con node:test
npm run qa           # verify + test
npm run package      # genera dist/FlowForge-<versión>.zip con solo lo esencial
npm run qa:browser   # QA real en Chrome/Edge headless con fixtures locales (requiere navegador)
```

> En Windows, si PowerShell bloquea `npm.ps1` por la política de ejecución, usa `npm.cmd run qa` (o ejecuta `node scripts/verify.mjs` y `node --test` directamente).

`scripts/verify.mjs` comprueba:

- `node --check` de todos los JS/MJS del proyecto.
- Codificación UTF-8 sin caracteres de reemplazo.
- Que cada `import`/`export ... from` relativo resuelva a un archivo real.
- `manifest.json`: MV3, versión, descripción ≤132, permisos previstos, recursos existentes y versión alineada con `shared/whats-new.js` y `package.json`.
- `sidepanel/panel.html`: IDs duplicados, scripts módulo existentes, ausencia de scripts/handlers inline (CSP MV3), CSS existente y todos los IDs usados desde `sidepanel/*.js`.
- Restos de ajustes/funciones eliminados (`realBatchMode`, `sequentialNaming`, PIN, etc.).

Las pruebas unitarias cubren naming de descargas, cola/reintentos, referencias, pacing, freno de actividad inusual, almacenamiento normalizado y helpers de Flow (comandos directos, modo agente, aspecto, modelo, duración, resolución y cantidad).

El QA de navegador (`qa/browser/`) usa un servidor HTTP local sin dependencias y Chrome/Edge headless por CDP. No necesita tu cuenta de Google: sirve fixtures que reproducen el compositor clásico, el agent-centric, el panel de ajustes migrado, el panel de agente y el switch «Flow agent». Comprueba que nunca se pulsa Generar en los caminos de error.

Para publicar una versión: actualiza la versión en `manifest.json`, `package.json`, `shared/whats-new.js`, `README.md` e `INSTALAR.md`, confirma con `npm run qa`, ejecuta `npm run package` y crea una Release en GitHub con el tag `vX.Y.Z` adjuntando `dist/FlowForge-X.Y.Z.zip`. Con GitHub CLI instalado y autenticado (`gh auth login`):

```powershell
gh release create vX.Y.Z dist/FlowForge-X.Y.Z.zip --title "FlowForge X.Y.Z" --generate-notes
```

## Prueba manual en Chrome (E2E)

1. **Carga**: `chrome://extensions` → recargar FlowForge → abrir panel. No debe haber errores en la consola del service worker ni en la página.
2. **Lote de imágenes**: añade 3 prompts (`Nombre | prompt` opcional), pulsa Iniciar. Deben generarse de uno en uno, con pausa, y descargarse en `Descargas/FlowAutomator/AAAA-MM-DD/NNN_prompt.png`.
3. **Numeración**: repite otro lote el mismo día. Debe continuar desde el último número existente, no reiniciar en 001.
4. **Stop/Reanudar**: durante una generación pulsa Stop; el ítem vuelve a EN COLA y Flow deja de trabajar. Iniciar lo retoma. Cerrar el panel con «Seguir en segundo plano» activo no detiene el lote; desactivado, lo detiene.
5. **Modo compuesto**: activa «Modo compuesto» y pega varios párrafos. Debe crear un ítem por párrafo (nunca enviar la frase meta «Genera varias imágenes…» a Flow).
6. **Referencias**: crea una biblioteca, añade una imagen con etiqueta `@hero`, escribe un prompt con `@hero` y genera. Debe adjuntarse la imagen; si borras la referencia, el panel avisa.
7. **Foto→Vídeo**: añade N imágenes y N prompts, genera. Tras 3 fallos, el ítem ofrece **Editar**; guardar y reintentar lo devuelve a la cola.
8. **Historia**: crea escenas, genera y aprueba foto/vídeo. El vídeo debe quedar descargado o marcado como «en tu carpeta».
9. **Descarga interrumpida**: cancela una descarga desde Chrome. El ítem no debe quedar como HECHA; los errores pasajeros se reintentan hasta 3 veces.
10. **Accesibilidad**: con Tab recorre pestañas de Ajustes/Pantalla (flechas para cambiar), abre el diálogo de referencias, comprueba que Escape cancela y que el foco vuelve al botón de origen.
11. **Nuevo compositor (0.8.26)**: con un proyecto en Flow, genera una imagen y un vídeo; si aparece el panel de agente o el switch «Flow agent», la extensión debe cerrarlo/apagarlo y continuar. Si Flow no permite fijar el modo o el formato pedidos, debe avisar en el panel y no gastar créditos.
12. **Diagnóstico (0.8.27)**: con el lote parado, pulsa «Diagnóstico»; debe indicar «Content script: conectado (tab …, sin lote en marcha)», mostrar la sección «Content Script (tab …)» y «Hook version: 4».

## Arquitectura

| Archivo | Papel |
| --- | --- |
| `background.js` | Service worker: cola, ajustes, orquestación, inyección, debugger/CDP, descargas y registro duradero. |
| `content/loader.js` | Content script clásico idempotente que importa el agente como módulo. |
| `content/flow-agent.js` | Automatización de la página de Flow: prompt, ajustes, referencias, foto→vídeo, descarga. |
| `content/flow-dom.js` | Visibilidad real, teclas/gestos de confianza, overlays bloqueantes y localización del panel/selector vivo. |
| `content/flow-controls.js` | Recuperación del modo agente, comando directo y apertura/cierre estricto de ajustes. |
| `content/flow-settings.js` | Motores de ajustes para el panel migrado y el panel clásico. |
| `content/flow-refs.js` | Subida y mención de referencias (popover «+», `@`, fallback de arrastre). |
| `content/flow-frames.js` | Ranuras Iniciar/Fin de `/animate` y Foto→Vídeo. |
| `content/selectors.js` | Punto único de selectores del DOM de Flow. |
| `content/page-hook.js` | Hook en el mundo de la página para capturar respuestas XHR/fetch de Flow. |
| `shared/` | Lógica pura y stores: cola, storage, referencias, frames, historia, cuota local, freno, pacing, naming, opciones de Flow. |
| `sidepanel/` | UI del panel: cola, ajustes, referencias, frames, historia, ayuda, novedades. |
| `story-runner.js` | Runner de la función Historia. |
| `scripts/verify.mjs` | Verificación estática sin dependencias. |
| `scripts/package-release.mjs` | Empaquetador ZIP determinista sin dependencias. |
| `qa/browser/` | Fixtures y pruebas de navegador (Chrome/Edge headless por CDP). |
| `tests/` | Pruebas unitarias con `node:test`. |

### Estados y claves de almacenamiento

- `flowAutomatorState`: estado principal (`schemaVersion: 2`, cola, ajustes, historial). Se normaliza al leer y se escribe en serie para no pisar cambios concurrentes.
- `faDownloadRegistry`: descargas iniciadas por la extensión, para marcar un ítem como HECHO solo cuando Chrome confirma `state.complete`; se reconcilia al arrancar el worker.
- `faPersonalUsage`: contadores locales diarios (UTC), serializados para evitar carreras.
- Bibliotecas de referencias, frames e historia usan IndexedDB para blobs y `chrome.storage.local` para metadatos.

### Modo compuesto

Cada párrafo/línea separada por el separador configurado se convierte en un ítem independiente de la cola. No existe un modo de generación compuesta en el agente: Flow recibe siempre un prompt individual.

## Seguridad y privacidad

- Sin telemetría remota ni peticiones a servidores propios.
- Todo se guarda localmente (`chrome.storage.local` e IndexedDB).
- El panel escapa texto antes de insertarlo como HTML y no usa scripts inline (CSP MV3).
- Solo se descargan URLs `https` de hosts de Google/Flow o `data:` de imagen/vídeo.
- El depurador se adjunta únicamente a la pestaña de Flow durante el trabajo y se suelta al parar/terminar.

## Solución de problemas

- **«No se pudo conectar con la pestaña»**: recarga Flow (F5) y vuelve a pulsar Iniciar; la extensión intenta reinyectar el content script.
- **«Modo agente activo»**: cierra el panel de agente o apaga «Flow agent»/«Agente» en Flow y vuelve a pulsar Iniciar. La extensión lo intenta sola una vez; si no puede confirmarlo, no genera.
- **«Interfaz de Flow desconocida»**: recarga Flow (F5) en un proyecto con la caja de prompt visible. Si sigue igual, Google puede haber cambiado el HTML: pulsa «Diagnóstico» y revisa `content/selectors.js`.
- **«El panel de ajustes no se cerró»**: recarga Flow (F5) y reintenta; no se generó nada con ajustes a medias.
- **Flow pide «elegir dónde guardar»**: desactiva esa opción en `chrome://settings/downloads` para que las descargas se guarden solas.
- **Aviso de actividad inusual**: espera el tiempo indicado; el panel no bloquea, solo recomienda.
- **La consola del service worker muestra errores**: abre `chrome://extensions` → FlowForge → «service worker» y revisa el primer error; los fallos de descarga/reintento se registran con prefijo `[FlowForge]`.
