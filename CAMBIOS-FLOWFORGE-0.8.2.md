# FlowForge 0.8.2 — arreglos críticos y optimización

## Errores corregidos

1. **La extensión no cargaba su script dentro de Google Flow.** `shared/frames.js` importa `shared/personal-limits.js`,
   pero ese archivo no estaba en `web_accessible_resources` del `manifest.json`. Chrome rechazaba todo el módulo y
   `content/loader.js` mostraba «no se pudo cargar flow-agent»: el panel decía «No se pudo conectar con la pestaña de
   Google Flow». Ahora está declarado y el script carga.
2. **`panel.js` usaba `utcDay` sin importarla.** En cuanto el lote empezaba a generar, cada actualización de estado
   lanzaba `ReferenceError` a mitad del repintado y dejaba sin actualizar la tarjeta de Historia y su bloqueo.

## Optimización del panel

- Las difusiones de estado del lote (varias por prompt) se juntan en un solo repintado con el estado más reciente
  (80 ms). Prueba con 40 difusiones y 300 prompts en cola: **40 reconstrucciones de la cola → 1** y
  **120 lecturas de almacenamiento → 3**.
- Las miniaturas de referencias y de Foto→Vídeo se leen en paralelo (antes, una detrás de otra) y dos peticiones
  simultáneas de la misma miniatura comparten una sola lectura (no se duplican las URL de blob).
- Si una parte del repintado falla, las demás se siguen pintando.

## Datos sensibles

Se revisó la carpeta completa: no contiene claves, tokens, contraseñas, cuentas ni direcciones de servicios. Los datos
del usuario (cola, bibliotecas, historias y ajustes) están en el perfil de Chrome, no en la carpeta.
Ver «Seguridad y tus archivos» en el Centro de ayuda.

## Probado y descartado

`use_dynamic_url` en `web_accessible_resources` (oculta los archivos a las páginas) rompe la carga del script en Flow
con el cargador actual, por lo que no se usa.
