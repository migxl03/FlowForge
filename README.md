# FlowForge 0.8.25

Extensión de Chrome (Manifest V3) para automatizar lotes de imágenes y vídeos en Google Flow: cola persistente, referencias con etiquetas, Foto→Vídeo, Historia, pausas anti-límites y descargas ordenadas.

> Uso personal. No amplía las cuotas de Google Flow ni evita sus límites. Requiere una cuenta con acceso a Flow y aceptar sus términos.

## Instalar (modo desarrollador)

1. Abre `chrome://extensions`.
2. Activa **Modo de desarrollador**.
3. Pulsa **Cargar descomprimida** y elige esta carpeta (`flowforge`, la que contiene `manifest.json`).
4. Abre o recarga `https://flow.google.com` y abre el panel lateral de FlowForge.
5. Si actualizas la extensión con una pestaña de Flow ya abierta, el background reinyecta el content script; si algo no responde, recarga Flow (F5).

Permisos: `storage`, `unlimitedStorage`, `downloads`, `scripting`, `sidePanel`, `debugger` y `alarms`; host único `https://flow.google.com/*`. El permiso `debugger` es necesario para emitir clics/teclas reales (`isTrusted`) que Flow exige para generar.

## Verificación y pruebas

Requiere Node.js 20 o superior (probado con Node 26). No hay dependencias externas.

```powershell
npm run verify   # sintaxis, imports, manifest MV3, HTML/IDs, restos obsoletos
npm test         # pruebas unitarias de módulos puros con node:test
npm run qa       # verify + test
```

> En Windows, si PowerShell bloquea `npm.ps1` por la política de ejecución, usa `npm.cmd run qa` (o ejecuta `node scripts/verify.mjs` y `node --test` directamente).

`scripts/verify.mjs` comprueba:

- `node --check` de todos los JS de la extensión.
- Codificación UTF-8 sin caracteres de reemplazo.
- Que cada `import`/`export ... from` relativo resuelva a un archivo real.
- `manifest.json`: MV3, versión, descripción ≤132, permisos previstos, recursos existentes y versión alineada con `shared/whats-new.js`.
- `sidepanel/panel.html`: IDs duplicados, scripts módulo existentes, ausencia de scripts/handlers inline (CSP MV3), CSS existente y todos los IDs usados desde `sidepanel/*.js`.
- Restos de ajustes/funciones eliminados (`realBatchMode`, `sequentialNaming`, PIN, etc.).

Las pruebas cubren naming de descargas, cola/reintentos, referencias, pacing, freno de actividad inusual, almacenamiento normalizado y helpers de Flow.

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

## Arquitectura

| Archivo | Papel |
| --- | --- |
| `background.js` | Service worker: cola, ajustes, orquestación, inyección, debugger/CDP, descargas y registro duradero. |
| `content/loader.js` | Content script clásico idempotente que importa el agente como módulo. |
| `content/flow-agent.js` | Automatización de la página de Flow: prompt, ajustes, referencias, foto→vídeo, descarga. |
| `content/page-hook.js` | Hook en el mundo de la página para capturar respuestas XHR/fetch de Flow. |
| `shared/` | Lógica pura y stores: cola, storage, referencias, frames, historia, cuota local, freno, pacing, naming. |
| `sidepanel/` | UI del panel: cola, ajustes, referencias, frames, historia, ayuda, novedades. |
| `story-runner.js` | Runner de la función Historia. |
| `scripts/verify.mjs` | Verificación estática sin dependencias. |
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
- **Flow pide «elegir dónde guardar»**: desactiva esa opción en `chrome://settings/downloads` para que las descargas se guarden solas.
- **Aviso de actividad inusual**: espera el tiempo indicado; el panel no bloquea, solo recomienda. Revisa `CAMBIOS-FLOWFORGE-0.8.2.md` para el historial de cambios.
- **La consola del service worker muestra errores**: abre `chrome://extensions` → FlowForge → «service worker» y revisa el primer error; los fallos de descarga/reintento se registran con prefijo `[FlowForge]`.
