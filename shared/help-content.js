// Contenido del Centro de ayuda. Solo datos: lo pinta sidepanel/help-ui.js.
// Cada tema: { id, title, items: [{ q, a: [párrafos], steps?: [pasos] }] }.
export const HELP_SECTIONS = [
  {
    id: "start",
    title: "Primeros pasos",
    items: [
      {
        q: "¿Cómo genero mis primeras imágenes o vídeos?",
        steps: [
          "Abre https://flow.google.com/ en una pestaña de Chrome y entra en tu proyecto.",
          "Abre FlowForge desde el icono de extensiones.",
          "Escribe tus prompts, uno por línea, y pulsa «Añadir a la cola».",
          "Pulsa «Iniciar». FlowForge escribe cada prompt en Flow, espera el resultado y lo descarga.",
        ],
        a: ["Puedes poner un nombre de archivo antes del prompt separándolos con «|». Por ejemplo: «ESCENA 1 | un robot en el desierto»."],
      },
      {
        q: "¿Tengo que dejar la pestaña de Flow abierta mientras genera?",
        a: [
          "Sí. FlowForge trabaja dentro de la pestaña de Google Flow, así que debe seguir abierta con tu proyecto.",
          "Mientras genera, no la cierres ni cambies de proyecto, y evita pulsar cosas dentro de Flow: la extensión las está usando. Puedes trabajar en otras pestañas.",
        ],
      },
      {
        q: "¿Dónde se guardan los archivos?",
        a: ["Se descargan con el sistema de descargas de Chrome, en tu carpeta de Descargas, con el nombre que pusiste (o uno sacado del prompt). Si hay un nombre repetido, Chrome añade un número."],
      },
      {
        q: "¿Qué diferencia hay entre Texto→Escena, Foto→Vídeo e Historia?",
        a: [
          "Texto→Escena: genera imágenes o vídeos a partir de prompts de texto.",
          "Foto→Vídeo: anima tus imágenes; cada imagen se usa como primer fotograma de un vídeo.",
          "Historia: encadena escenas para contar una historia seguida. Mientras una historia está en marcha, el lote normal queda bloqueado.",
        ],
      },
    ],
  },
  {
    id: "problems",
    title: "Problemas habituales",
    items: [
      {
        q: "«No se pudo conectar con la pestaña de Google Flow»",
        a: ["Recarga la pestaña de Flow con F5 y vuelve a pulsar «Iniciar». Pasa si abriste Flow antes de instalar o actualizar la extensión."],
      },
      {
        q: "«El botón Generar no se activó» o «No se encontró la caja de texto»",
        a: [
          "Flow aún no había terminado de cargar o está mostrando otra pantalla. Entra en tu proyecto, espera a que cargue por completo y pulsa «Reintentar».",
          "Si pasa siempre, Google puede haber cambiado su página: hará falta una actualización de la extensión.",
        ],
      },
      {
        q: "Aviso de «actividad inusual» o de rechazos",
        a: [
          "Google detectó mucho ritmo o rechazó varios prompts. Elige «Esperar» y no insistas: repetir lo mismo hace que Google frene tu cuenta.",
          "Si te rechaza prompts por políticas, cambia el texto antes de reintentar.",
        ],
      },
      {
        q: "El vídeo se generó pero no se descargó",
        a: [
          "En portátiles Flow abre el vídeo un momento y vuelve a la cuadrícula: es la extensión cogiendo el enlace. No toques la pestaña.",
          "Si Google bloquea la descarga, FlowForge te lo dice. Revisa también que Chrome no esté pidiendo dónde guardar cada archivo (chrome://settings/downloads).",
        ],
      },
      {
        q: "Las referencias @ no se adjuntan",
        a: [
          "Comprueba que la imagen sigue en tu biblioteca y que la @etiqueta del prompt coincide con su nombre. Puedes pulsar «Auto-Tag» para volver a buscar las etiquetas en los prompts pendientes.",
          "Si sigue fallando, recarga Flow (F5) y reintenta.",
        ],
      },
      {
        q: "«El modelo no está disponible» o «Flow no aceptó la duración»",
        a: ["Tu cuenta de Flow no ofrece ese modelo o esa duración. Elige otro en Ajustes → Vídeo. FlowForge se detiene a propósito para no gastar créditos de más."],
      },
      {
        q: "«Modo agente activo» o «La interfaz de Flow no se reconoce»",
        a: [
          "Flow cambió en diciembre de 2026: si está abierto el panel de agente o el interruptor «Agente»/«Flow agent», FlowForge intenta cerrarlo y apagarlo una sola vez. Si no lo consigue, se detiene sin generar.",
          "Cierra el panel de agente o apaga «Agente»/«Flow agent» a mano, recarga Flow (F5) y vuelve a pulsar Iniciar. Si sigue diciendo interfaz desconocida, pulsa «Diagnóstico» y comprueba que estás dentro de un proyecto con la caja de prompt visible.",
        ],
      },
      {
        q: "El panel sale en blanco o con errores",
        steps: [
          "Abre chrome://extensions.",
          "Busca FlowForge y pulsa el icono de recargar.",
          "Cierra y abre el panel de nuevo. Si persiste, mira «Errores» en la tarjeta de la extensión.",
        ],
        a: [],
      },
    ],
  },
  {
    id: "limits",
    title: "Límites y créditos",
    items: [
      {
        q: "¿Qué límites aplica FlowForge?",
        a: [
          "FlowForge lleva contadores locales de seguridad por día: hasta 10 000 generaciones de imagen y 10 000 de vídeo (Texto→Vídeo, Foto→Vídeo e Historia cuentan como vídeo).",
          "No amplían los créditos ni la cuota que Google Flow da a tu cuenta. Si Flow dice que llegaste a su límite, la cola se detiene.",
        ],
      },
    ],
  },
  {
    id: "security",
    title: "Seguridad y tus archivos",
    items: [
      {
        q: "¿Hay datos míos o secretos dentro de la carpeta de la extensión?",
        a: [
          "No. La carpeta solo contiene el código, los iconos y la configuración de fábrica: no guarda claves, contraseñas, cuentas ni direcciones de servicios.",
          "La cola, las bibliotecas de referencias, las historias y los ajustes viven en el perfil de Chrome, no en la carpeta. Quien copie la carpeta se lleva únicamente el código y empieza vacío.",
          "Esos datos del perfil están protegidos por el usuario de Windows (y por BitLocker, si lo activas).",
        ],
      },
      {
        q: "¿Cómo evito que me copien la extensión?",
        a: [
          "Chrome necesita leer el código de una extensión en texto normal, así que ninguna extensión puede impedir del todo que se copie su carpeta. Lo que sí ayuda:",
          "Bloquea la sesión de Windows al alejarte, no compartas la carpeta ni el .zip, activa el cifrado del disco (BitLocker) y no instales la carpeta en equipos que no son tuyos.",
          "No subas la carpeta a servicios públicos de nube o de código.",
        ],
      },
    ],
  },
];

// Texto plano de un tema/pregunta, para el buscador.
export function itemText(section, item) {
  return [section.title, item.q, ...(item.a || []), ...(item.steps || [])].join(" ");
}
const fold = (s) => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// Devuelve las preguntas que contienen todas las palabras buscadas (sin tildes ni mayúsculas).
export function searchHelp(query, sections = HELP_SECTIONS) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return sections
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => {
        const text = fold(itemText(section, item));
        return words.every((w) => text.includes(w));
      }),
    }))
    .filter((section) => section.items.length > 0);
}
