#!/usr/bin/env python3
"""
FlowForge - Animación Promocional STICKMAN PRO (9:16 vertical)
Duración: 45s exactos | 1080x1920 @ 30fps | H.264 CRF 18

ESTILO STICKMAN CLÁSICO PRO:
- Cuerpo: líneas blancas (#FFFFFF) + relleno blanco semi-transparente
- Sin rostro (ni ojos, ni boca, ni nariz)
- Principiante: manchas grises (#888888) = cansancio
- Experto: limpio, 10% más alto
- Fondo: negro puro (#000000) con partículas doradas sutiles

VOICE DIRECTION (para ElevenLabs):
- Voz: Hombre, 30-35 años, natural, profesional, grave pero cálido
- Modelo: Eleven Multilingual v2 | Stability: 0.35 | Similarity: 0.85 | Style: 0.15
- Emociones: Frustración real → Empatía → Autoridad → Inspiración
"""

import math, os, sys, random, json
sys.path.insert(0, r"C:\Users\LENOVO ESCRITORIO\.config\opencode\skills\video-studio\scripts")
from vs_anim import *

# ─── CONFIG 9:16 VERTICAL ──────────────────────────────────────
W, H = 1080, 1920
FPS = 30
DURATION = 45.0

# Paleta estricta
BLACK       = "#000000"
WHITE       = "#FFFFFF"
WHITE_FILL  = (255, 255, 255, 180)   # Relleno stickman (alpha 180/255)
GRAY_TIRED  = "#888888"              # Manchas cansancio
GOLD        = "#FFB84D"              # Highlight / acento
GOLD_DIM    = "#FFD18A"
VIOLET      = "#7C5CFF"
BLUE        = "#4DA3FF"
RED_ERR     = "#FF6B6B"
INK_DIM     = "#9AA3C8"

# Semilla consistente
random.seed(42)
PARTICLES = [(random.random()*W, random.random()*H, random.uniform(0.4, 1.5), random.uniform(0.1, 0.35), random.uniform(0, 6.28)) for _ in range(60)]

# ─── TIMING ESCENAS (suma 45.0s) ───────────────────────────────
SCENES = [
    ("hook",           0.00,  4.50),   # +0.5s para pausa dramática
    ("identificacion", 4.50, 11.00),   # 6.5s
    ("amplificacion",  11.00, 19.00),  # 8.0s
    ("solucion",       19.00, 28.00),  # 9.0s
    ("beneficios",     28.00, 37.00),  # 9.0s
    ("transformacion", 37.00, 41.50),  # 4.5s
    ("cta",            41.50, 45.00),  # 3.5s
]

# ─── GUION CON TIMING PALABRA-POR-PALABRA (para SRT + highlight) ──────
# Formato: (inicio_s, fin_s, "texto completo", [(palabra, inicio_rel, fin_rel), ...])
SCRIPT_WORDS = [
    # HOOK (0:00-0:04.5)
    (0.00, 4.50, "La escena 1 quedó perfecta… la escena 2 convirtió a tu protagonista en otra persona.",
     [("La",0.00,0.15),("escena",0.15,0.35),("1",0.35,0.45),("quedó",0.45,0.65),("perfecta…",0.65,1.30),  # PAUSA 0.8s aquí
      ("la",2.10,2.20),("escena",2.20,2.40),("2",2.40,2.50),("convirtió",2.50,2.80),("a",2.80,2.88),("tu",2.88,2.95),
      ("protagonista",2.95,3.30),("en",3.30,3.38),("otra",3.38,3.55),("persona.",3.55,4.10)]),
    
    # IDENTIFICACIÓN (4.5-11.0)
    (4.50, 11.00, "Y ahora tienes que repetir el prompt, cambiar referencias, regenerar imágenes y volver a empezar. Una y otra vez.",
     [("Y",4.50,4.62),("ahora",4.62,4.85),("tienes",4.85,5.05),("que",5.05,5.12),("repetir",5.12,5.38),("el",5.38,5.43),
      ("prompt,",5.43,5.65),("cambiar",5.65,5.95),("referencias,",5.95,6.30),("regenerar",6.30,6.65),("imágenes",6.65,7.00),
      ("y",7.00,7.07),("volver",7.07,7.30),("a",7.30,7.37),("empezar.",7.37,7.80),("Una",7.80,7.95),("y",7.95,8.02),
      ("otra",8.02,8.20),("vez.",8.20,8.60)]),
    
    # AMPLIFICACIÓN (11.0-19.0)
    (11.00, 19.00, "Mientras tanto, tus escenas se acumulan, tus archivos se desordenan y producir un solo vídeo empieza a consumir horas.",
     [("Mientras",11.00,11.25),("tanto,",11.25,11.45),("tus",11.45,11.55),("escenas",11.55,11.80),("se",11.80,11.87),
      ("acumulan,",11.87,12.15),("tus",12.15,12.23),("archivos",12.23,12.55),("se",12.55,12.62),("desordenan",12.62,13.00),
      ("y",13.00,13.07),("producir",13.07,13.35),("un",13.35,13.42),("solo",13.42,13.55),("vídeo",13.55,13.78),
      ("empieza",13.78,14.05),("a",14.05,14.12),("consumir",14.12,14.45),("horas.",14.45,15.00)]),
    
    # SOLUCIÓN (19.0-28.0)
    (19.00, 28.00, "Por eso existe FlowForge: una herramienta diseñada para automatizar y organizar tu producción con IA. Genera tus escenas, administra tus archivos y mantén tus proyectos bajo control desde un mismo lugar.",
     [("Por",19.00,19.12),("eso",19.12,19.25),("existe",19.25,19.45),("FlowForge:",19.45,19.85),("una",19.85,19.93),
      ("herramienta",19.93,20.20),("diseñada",20.20,20.45),("para",20.45,20.55),("automatizar",20.55,20.85),
      ("y",20.85,20.92),("organizar",20.92,21.20),("tu",21.20,21.27),("producción",21.27,21.55),("con",21.55,21.62),
      ("IA.",21.62,21.90),("Genera",21.90,22.15),("tus",22.15,22.22),("escenas,",22.22,22.45),("administra",22.45,22.75),
      ("tus",22.75,22.82),("archivos",22.82,23.10),("y",23.10,23.17),("mantén",23.17,23.40),("tus",23.40,23.47),
      ("proyectos",23.47,23.75),("bajo",23.75,23.83),("control",23.83,24.10),("desde",24.10,24.18),("un",24.18,24.25),
      ("mismo",24.25,24.38),("lugar.",24.38,24.80)]),
    
    # BENEFICIOS (28.0-37.0)
    (28.00, 37.00, "Organiza tus generaciones automáticamente, trabaja con referencias de personajes para mantener su continuidad y dedica menos tiempo a tareas repetitivas.",
     [("Organiza",28.00,28.28),("tus",28.28,28.35),("generaciones",28.35,28.70),("automáticamente,",28.70,29.20),
      ("trabaja",29.20,29.45),("con",29.45,29.52),("referencias",29.52,29.85),("de",29.85,29.92),("personajes",29.92,30.30),
      ("para",30.30,30.38),("mantener",30.38,30.65),("su",30.65,30.72),("continuidad",30.72,31.10),("y",31.10,31.17),
      ("dedica",31.17,31.40),("menos",31.40,31.55),("tiempo",31.55,31.75),("a",31.75,31.82),("tareas",31.82,32.05),
      ("repetitivas.",32.05,32.55)]),
    
    # TRANSFORMACIÓN (37.0-41.5)
    (37.00, 41.50, "Deja de pelearte con cada escena y empieza a concentrarte en lo que realmente importa: contar historias.",
     [("Deja",37.00,37.18),("de",37.18,37.25),("pelearte",37.25,37.55),("con",37.55,37.62),("cada",37.62,37.72),
      ("escena",37.72,37.95),("y",37.95,38.02),("empieza",38.02,38.25),("a",38.25,38.32),("concentrarte",38.32,38.70),
      ("en",38.70,38.77),("lo",38.77,38.83),("que",38.83,38.92),("realmente",38.92,39.20),("importa:",39.20,39.50),
      ("contar",39.50,39.75),("historias.",39.75,40.20)]),
    
    # CTA (41.5-45.0)
    (41.50, 45.00, "Conoce FlowForge. Tu producción con IA puede ir mucho más allá.",
     [("Conoce",41.50,41.78),("FlowForge.",41.78,42.25),("Tu",42.25,42.33),("producción",42.33,42.60),
      ("con",42.60,42.67),("IA",42.67,42.85),("puede",42.85,43.05),("ir",43.05,43.13),("mucho",43.13,43.30),
      ("más",43.30,43.42),("allá.",43.42,44.00)]),
]

# ─── GENERAR SRT PALABRA-POR-PALABRA ───────────────────────────
def generate_word_srt():
    lines = []
    idx = 1
    for scene_start, scene_end, full_text, words in SCRIPT_WORDS:
        for word, w_start, w_end in words:
            start_ms = int(w_start * 1000)
            end_ms = int(w_end * 1000)
            h1, m1, s1, ms1 = start_ms//3600000, (start_ms%3600000)//60000, (start_ms%60000)//1000, start_ms%1000
            h2, m2, s2, ms2 = end_ms//3600000, (end_ms%3600000)//60000, (end_ms%60000)//1000, end_ms%1000
            lines.append(f"{idx}")
            lines.append(f"{h1:02d}:{m1:02d}:{s1:02d},{ms1:03d} --> {h2:02d}:{m2:02d}:{s2:02d},{ms2:03d}")
            lines.append(f"<font color='#FFB84D'>{word}</font>")  # Amarillo para palabra actual
            lines.append("")
            idx += 1
    return "\n".join(lines)

# ─── VOICE DIRECTION PARA ELEVENLABS (SSML-style) ───────────────
VOICE_SSML = '''<speak>
  <prosody rate="0.92" pitch="-2%" volume="medium">
    <!-- HOOK: FRUSTRACIÓN REAL, GANACHO INMEDIATO -->
    <emphasis level="moderate">La escena 1 quedó perfecta…</emphasis>
    <break time="850ms"/>  <!-- PAUSA CRÍTICA: 0.85s -->
    <emphasis level="strong">la escena 2 convirtió a tu protagonista en <prosody pitch="+3%" rate="0.85">otra persona</prosody>.</emphasis>
    
    <!-- IDENTIFICACIÓN: EMPATÍA, CERCANÍA -->
    <break time="300ms"/>
    Y ahora tienes que repetir el prompt, cambiar referencias, regenerar imágenes y volver a empezar.
    <break time="200ms"/>
    Una y otra vez.
    
    <!-- AMPLIFICACIÓN: PESO, PREOCUPACIÓN -->
    <break time="300ms"/>
    Mientras tanto, tus escenas se acumulan, tus archivos se desordenan y producir un solo vídeo empieza a consumir horas.
    
    <!-- SOLUCIÓN: AUTORIDAD, CONFIANZA, CLARIDAD -->
    <break time="400ms"/>
    <prosody rate="0.95" pitch="-1%">Por eso existe <emphasis level="moderate">FlowForge</emphasis>: una herramienta diseñada para automatizar y organizar tu producción con IA.</prosody>
    <break time="150ms"/>
    Genera tus escenas, administra tus archivos y mantén tus proyectos bajo control desde un mismo lugar.
    
    <!-- BENEFICIOS: ENERGÍA POSITIVA, CLARIDAD -->
    <break time="300ms"/>
    <prosody rate="1.0">Organiza tus generaciones automáticamente, trabaja con referencias de personajes para mantener su continuidad y dedica menos tiempo a tareas repetitivas.</prosody>
    
    <!-- TRANSFORMACIÓN: INSPIRACIÓN, LIBERACIÓN -->
    <break time="400ms"/>
    <prosody rate="0.93" pitch="+1%">Deja de pelearte con cada escena y empieza a concentrarte en lo que realmente importa: <emphasis level="moderate">contar historias</emphasis>.</prosody>
    
    <!-- CTA: DIRECTO, CONFIANZA, ACCIÓN -->
    <break time="500ms"/>
    <prosody rate="0.98" pitch="-1%"><emphasis level="strong">Conoce FlowForge.</emphasis> Tu producción con IA puede ir mucho más allá.</prosody>
  </prosody>
</speak>'''

# ─── FUNCIÓN STICKMAN CLÁSICO PRO ──────────────────────────────
def draw_stickman_pro(f, cx, cy, scale=1.0, alpha=1.0, variant="expert", t=0, tired_amount=0.0):
    """
    variant: "beginner" (cansado, manchas grises) | "expert" (limpio, +10% alto)
    tired_amount: 0.0 a 1.0 (solo para beginner)
    """
    s = scale * (1.1 if variant == "expert" else 1.0)
    a = alpha
    c = WHITE
    tired_c = GRAY_TIRED
    
    # Dimensiones base
    head_r = 26 * s
    head_y = cy - 85 * s
    shoulder_y = head_y + head_r + 6 * s
    hip_y = shoulder_y + 62 * s
    shoulder_w = 38 * s
    hip_w = 30 * s
    
    # ─── CUERPO (relleno blanco semi-transparente + contorno) ──────
    # Torso relleno (trapecio)
    torso_pts = [
        (cx - shoulder_w, shoulder_y),
        (cx + shoulder_w, shoulder_y),
        (cx + hip_w, hip_y),
        (cx - hip_w, hip_y),
    ]
    f.polygon(torso_pts, WHITE_FILL, alpha=a*0.7)
    # Outline con líneas
    f.line(torso_pts[0][0], torso_pts[0][1], torso_pts[1][0], torso_pts[1][1], c, width=int(2*s), alpha=a)
    f.line(torso_pts[1][0], torso_pts[1][1], torso_pts[2][0], torso_pts[2][1], c, width=int(2*s), alpha=a)
    f.line(torso_pts[2][0], torso_pts[2][1], torso_pts[3][0], torso_pts[3][1], c, width=int(2*s), alpha=a)
    f.line(torso_pts[3][0], torso_pts[3][1], torso_pts[0][0], torso_pts[0][1], c, width=int(2*s), alpha=a)
    
    # Cuello
    neck_w = 8 * s
    f.line(cx - neck_w, head_y + head_r, cx - neck_w, shoulder_y, c, width=int(2*s), alpha=a)
    f.line(cx + neck_w, head_y + head_r, cx + neck_w, shoulder_y, c, width=int(2*s), alpha=a)
    
    # ─── BRAZOS ───────────────────────────────────────────────────
    elbow_len = 42 * s
    hand_len = 28 * s
    
    if variant == "beginner":
        # Brazos caídos, hombros caídos (cansancio)
        shoulder_drop = 8 * s * tired_amount
        l_shoulder = (cx - shoulder_w, shoulder_y + shoulder_drop)
        r_shoulder = (cx + shoulder_w, shoulder_y + shoulder_drop)
        l_elbow = (l_shoulder[0] - 5*s, shoulder_y + shoulder_drop + elbow_len)
        r_elbow = (r_shoulder[0] + 5*s, shoulder_y + shoulder_drop + elbow_len)
        l_hand = (l_elbow[0], l_elbow[1] + hand_len)
        r_hand = (r_elbow[0], r_elbow[1] + hand_len)
    else:
        # Experto: pose confiada, manos en caderas o relajadas
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (cx - 55*s, shoulder_y + 25*s)
        r_elbow = (cx + 55*s, shoulder_y + 25*s)
        l_hand = (cx - 65*s, l_elbow[1] + 10*s)
        r_hand = (cx + 65*s, r_elbow[1] + 10*s)
    
    # Dibujar brazos (línea + relleno sutil)
    for sh, el, ha in [(l_shoulder, l_elbow, l_hand), (r_shoulder, r_elbow, r_hand)]:
        f.line(sh[0], sh[1], el[0], el[1], c, width=int(3*s), alpha=a)
        f.line(el[0], el[1], ha[0], ha[1], c, width=int(3*s), alpha=a)
        f.circle(ha[0], ha[1], 6*s, WHITE_FILL, alpha=a*0.7)
        f.circle(ha[0], ha[1], 6*s, c, width=int(2*s), alpha=a)
    
    # ─── PIERNAS ──────────────────────────────────────────────────
    thigh_len = 50 * s
    calf_len = 48 * s
    
    if variant == "beginner":
        # Piernas juntas, peso en una
        lean = math.sin(t * 1.5) * 4 * s * tired_amount
        l_hip = (cx - hip_w + lean, hip_y)
        r_hip = (cx + hip_w + lean, hip_y)
        l_knee = (l_hip[0], hip_y + thigh_len)
        r_knee = (r_hip[0], hip_y + thigh_len)
        l_ankle = (l_knee[0], l_knee[1] + calf_len)
        r_ankle = (r_knee[0], r_knee[1] + calf_len)
    else:
        # Experto: postura ancha, estable
        l_hip = (cx - hip_w, hip_y)
        r_hip = (cx + hip_w, hip_y)
        l_knee = (l_hip[0] - 8*s, hip_y + thigh_len)
        r_knee = (r_hip[0] + 8*s, hip_y + thigh_len)
        l_ankle = (l_knee[0] - 5*s, l_knee[1] + calf_len)
        r_ankle = (r_knee[0] + 5*s, r_knee[1] + calf_len)
    
    for hp, kn, an in [(l_hip, l_knee, l_ankle), (r_hip, r_knee, r_ankle)]:
        f.line(hp[0], hp[1], kn[0], kn[1], c, width=int(4*s), alpha=a)
        f.line(kn[0], kn[1], an[0], an[1], c, width=int(4*s), alpha=a)
        # Pie
        f.line(an[0] - 12*s, an[1], an[0] + 12*s, an[1], c, width=int(3*s), alpha=a)
    
    # ─── CABEZA (círculo relleno blanco, SIN ROSTRO) ──────────────
    f.circle(cx, head_y, head_r, WHITE_FILL, alpha=a*0.85)
    f.circle(cx, head_y, head_r, c, width=int(2*s), alpha=a)
    
    # ─── MANCHAS GRIS CANSANCIO (solo beginner) ──────────────────
    if variant == "beginner" and tired_amount > 0:
        for _ in range(int(5 * tired_amount)):
            mx = cx + random.uniform(-head_r*0.7, head_r*0.7)
            my = head_y + random.uniform(-head_r*0.7, head_r*0.7)
            mr = random.uniform(3, 8) * s * tired_amount
            f.circle(mx, my, mr, tired_c, alpha=a * 0.6 * tired_amount)


def draw_bg_particles(f, t, alpha=1.0):
    for x, y, size, speed, phase in PARTICLES:
        px = x + math.sin(t * 0.12 + phase) * 30
        py = y + math.cos(t * 0.1 + phase) * 25
        a = alpha * (0.2 + 0.5 * (math.sin(t * speed + phase) + 1) / 2)
        f.circle(px, py, size, GOLD, alpha=a)


# ─── RENDER TEXTO CON HIGHLIGHT PALABRA ACTUAL ──────────────────
def draw_subtitles_word_by_word(f, t, words_list, cx, y_base, size=42):
    """
    Dibuja subtítulos: palabra actual en AMARILLO (#FFB84D), 
    pasadas en BLANCO, futuras en GRIS OSCURO (#555555)
    """
    current_word = None
    for word, w_start, w_end in words_list:
        if w_start <= t < w_end:
            current_word = word
            break
    
    if current_word is None:
        # Buscar la más cercana
        for word, w_start, w_end in reversed(words_list):
            if t >= w_start:
                current_word = word
                break
    
    if not current_word:
        return
    
    # Construir línea completa con colores
    full_text = " ".join([w for w,_,_ in words_list])
    # Para simplificar: dibujamos palabra por palabra con posicionamiento
    x = cx
    widths = []
    for w,_,_ in words_list:
        widths.append(f.text_width(w, size))
    total_w = sum(widths) + (len(widths)-1) * f.text_width(" ", size)
    x = cx - total_w / 2
    
    for i, (word, w_start, w_end) in enumerate(words_list):
        if t < w_start:
            color = "#555555"  # Futura: gris oscuro
        elif t >= w_end:
            color = WHITE      # Pasada: blanco
        else:
            color = GOLD       # Actual: amarillo
        
        a = 1.0
        # Efecto pop-in para palabra actual
        if w_start <= t < w_end:
            prog_word = (t - w_start) / max(0.001, w_end - w_start)
            scale = lerp(1.0, 1.12, 1 - abs(prog_word - 0.5) * 2)
            a = 1.0
        else:
            scale = 1.0
        
        f.text(word, x, y_base, size, color, alpha=a, scale=scale, 
               shadow=(0, 3, 10, 0.6), anchor="mm")
        x += widths[i] + f.text_width(" ", size)


# ─── ESCENAS ─────────────────────────────────────────────────────

def scene_hook(f, t, T):
    local_t = t
    f.fill(BLACK)
    draw_bg_particles(f, t, 0.5)
    
    # Dos "pantallas" verticales
    cx1, cx2 = W/2, W/2
    cy1 = H*0.28
    cy2 = H*0.68
    
    # ESCENA 1 - Principiante (cansado) - perfecta
    p1 = prog(local_t, 0.3, 1.0, "out_cubic")
    if p1 > 0:
        draw_stickman_pro(f, cx1, cy1, scale=0.7*p1, alpha=p1, variant="beginner", 
                         t=local_t, tired_amount=0.7)
        # Checkmark verde
        if p1 > 0.6:
            f.line(cx1-20, cy1, cx1-5, cy1+15, "#4ADE80", width=4, alpha=p1)
            f.line(cx1-5, cy1+15, cx1+25, cy1-25, "#4ADE80", width=4, alpha=p1)
    
    # ESCENA 2 - Principiante (cansado) - distorsionada (otra persona)
    p2 = prog(local_t, 1.5, 1.2, "out_cubic")
    if p2 > 0:
        draw_stickman_pro(f, cx2, cy2, scale=0.7*p2, alpha=p2, variant="beginner", 
                         t=local_t, tired_amount=0.9)
        # X roja / glitch
        if p2 > 0.6:
            f.line(cx2-25, cy2-25, cx2+25, cy2+25, RED_ERR, width=4, alpha=p2)
            f.line(cx2+25, cy2-25, cx2-25, cy2+25, RED_ERR, width=4, alpha=p2)
    
    # Flecha de transformación
    parrow = prog(local_t, 2.0, 0.8, "out_elastic")
    if parrow > 0:
        f.line(W/2, cy1+100, W/2, cy2-100, INK_DIM, width=2, alpha=parrow*0.4, p=parrow)
    
    # Subtítulos con highlight
    for w_start, w_end, full, words in SCRIPT_WORDS:
        if w_start <= local_t <= w_end:
            draw_subtitles_word_by_word(f, local_t, words, W/2, H*0.92, size=38)
            break


def scene_identificacion(f, t, T):
    local_t = t - 4.5
    f.fill(BLACK)
    draw_bg_particles(f, t, 0.5)
    
    cx = W/2
    cy = H*0.35
    
    # Stickman principiante frustrado
    draw_stickman_pro(f, cx, cy, scale=0.8, alpha=1, variant="beginner", 
                     t=local_t, tired_amount=0.9)
    
    # Pila de prompts "REPETIR"
    for i in range(5):
        pp = stagger(local_t, i, 0.5, 2.0, 0.2, "out_back")
        if pp > 0:
            py = cy + 140 + i * 50 * pp
            f.rect(cx-160, py-20, 320, 40, WHITE_FILL, alpha=0.3*pp)
            f.rect(cx-160, py-20, 320, 40, WHITE, width=2, alpha=pp)
            # Texto REPETIR en el primero
            if i == 0 and pp > 0.8:
                f.text("REPETIR PROMPT", cx, py, 24, RED_ERR, alpha=pp, weight="bold")
    
    # Bucle infinito sobre la cabeza
    loop_p = prog(local_t, 1.0, 3.0, "linear")
    if loop_p > 0:
        f.arc(cx, cy-140, 30, -90, -90+360*(loop_p%1), GOLD, width=3, alpha=0.8*min(1,loop_p))
        # Punta flecha
        ang = -90 + 360*(loop_p%1)
        ax = cx + 30 * math.cos(math.radians(ang))
        ay = cy-140 + 30 * math.sin(math.radians(ang))
        f.line(ax, ay, ax+8*math.cos(math.radians(ang+30)), ay+8*math.sin(math.radians(ang+30)), GOLD, width=3, alpha=0.8)
        f.line(ax, ay, ax+8*math.cos(math.radians(ang-30)), ay+8*math.sin(math.radians(ang-30)), GOLD, width=3, alpha=0.8)
    
    # Subtítulos
    for w_start, w_end, full, words in SCRIPT_WORDS:
        if w_start <= t <= w_end:
            draw_subtitles_word_by_word(f, t, words, W/2, H*0.92, size=36)
            break


def scene_amplificacion(f, t, T):
    local_t = t - 11.0
    f.fill(BLACK)
    draw_bg_particles(f, t, 0.6)
    
    cx = W/2
    cy = H*0.4
    
    # Stickman abrumado, archivos orbitando
    draw_stickman_pro(f, cx, cy, scale=0.7, alpha=1, variant="beginner", 
                     t=local_t, tired_amount=1.0)
    
    # Archivos/escaños orbitando (caos)
    for i in range(10):
        angle = i * 36 + local_t * 15
        r = 220 + 40 * math.sin(local_t * 0.8 + i)
        fx = cx + r * math.cos(math.radians(angle))
        fy = cy + r * 0.5 * math.sin(math.radians(angle))
        
        fp = stagger(local_t, i, 0.3, 5.0, 0.15, "out_cubic")
        if fp > 0:
            w, h = 140*fp, 90*fp
            rot = math.sin(local_t*2 + i) * 0.4 * fp
            f.rect(fx-w/2, fy-h/2, w, h, WHITE_FILL, alpha=0.4*fp, rotate=rot)
            f.rect(fx-w/2, fy-h/2, w, h, WHITE, width=1, alpha=fp, rotate=rot)
            # Mini stickman inconsistente en algunos
            if i % 3 == 0 and fp > 0.6:
                draw_stickman_pro(f, fx, fy, scale=0.15*fp, alpha=0.6*fp, variant="beginner", 
                                 t=local_t, tired_amount=1.0)
    
    # Reloj consumiendo horas (arriba derecha)
    clx, cly = W*0.85, H*0.12
    f.circle(clx, cly, 35, WHITE, width=2, alpha=0.6)
    # Aguja girando rápido
    ang = -90 + local_t * 200
    f.line(clx, cly, clx + 28*math.cos(math.radians(ang)), cly + 28*math.sin(math.radians(ang)), GOLD, width=3, alpha=0.8)
    f.text("HORAS", clx, cly+55, 18, INK_DIM, alpha=0.7)
    
    # Subtítulos
    for w_start, w_end, full, words in SCRIPT_WORDS:
        if w_start <= t <= w_end:
            draw_subtitles_word_by_word(f, t, words, W/2, H*0.92, size=36)
            break


def scene_solucion(f, t, T):
    local_t = t - 19.0
    f.fill(BLACK)
    draw_bg_particles(f, t, 0.7)
    
    cx = W/2
    cy = H*0.45
    
    # Transición: Principiante → Experto
    trans = prog(local_t, 0.5, 2.5, "inout_cubic")
    if trans < 0.5:
        # Principiante mejorando
        draw_stickman_pro(f, cx, cy, scale=0.8, alpha=1, variant="beginner", 
                         t=local_t, tired_amount=lerp(1.0, 0.0, trans*2))
    else:
        # Experto apareciendo
        exp_p = prog(local_t, 2.0, 1.5, "out_back")
        if exp_p > 0:
            draw_stickman_pro(f, cx, cy, scale=0.9*exp_p, alpha=exp_p, variant="expert", t=local_t)
    
    # Logo FlowForge (cubo isométrico)
    logo_p = prog(local_t, 1.0, 2.0, "out_back")
    if logo_p > 0:
        lx, ly = W/2, H*0.15
        size = 55 * logo_p
        # Cubo
        f.polygon([(lx, ly-size), (lx+size, ly), (lx, ly+size), (lx-size, ly)], WHITE_FILL, alpha=logo_p)
        f.polygon([(lx-size, ly), (lx, ly+size), (lx, ly+size*2), (lx-size*2, ly+size)], WHITE_FILL, alpha=logo_p*0.7)
        f.polygon([(lx, ly-size), (lx+size, ly), (lx+size, ly+size), (lx, ly)], WHITE_FILL, alpha=logo_p*0.5)
        # Outline dorado
        f.line(lx, ly-size, lx+size, ly, GOLD, width=3, alpha=logo_p)
        f.line(lx+size, ly, lx, ly+size, GOLD, width=3, alpha=logo_p)
        f.line(lx, ly+size, lx-size, ly, GOLD, width=3, alpha=logo_p)
        f.line(lx-size, ly, lx, ly-size, GOLD, width=3, alpha=logo_p)
        f.text("FlowForge", lx, ly+size+35, 32, GOLD, alpha=logo_p, weight="bold", shadow=(0,4,12,0.5))
    
    # 3 Features cards
    features = [
        ("⚙", "Automatiza", VIOLET),
        ("📁", "Organiza", BLUE),
        ("🎛", "Controla", GOLD),
    ]
    for i, (icon, label, col) in enumerate(features):
        fp = stagger(local_t, i, 3.0, 1.0, 0.2, "out_back")
        if fp > 0:
            fx = W*0.18 + i * W*0.31
            fy = H*0.72
            f.rect(fx-100, fy-40, 200, 80, WHITE_FILL, alpha=0.9*fp)
            f.rect(fx-100, fy-40, 200, 80, col, width=2, alpha=fp)
            f.text(icon, fx, fy-15, 36, col, alpha=fp)
            f.text(label, fx, fy+20, 22, WHITE, alpha=fp, weight="medium")
    
    # Subtítulos
    for w_start, w_end, full, words in SCRIPT_WORDS:
        if w_start <= t <= w_end:
            draw_subtitles_word_by_word(f, t, words, W/2, H*0.92, size=34)
            break


def scene_beneficios(f, t, T):
    local_t = t - 28.0
    f.fill(BLACK)
    draw_bg_particles(f, t, 0.6)
    
    # 3 columnas Expert stickman
    benefits = [
        ("Generaciones\nautomáticas", VIOLET),
        ("Referencias de\npersonajes", BLUE),
        ("Menos tareas\nrepetitivas", GOLD),
    ]
    
    for i, (desc, col) in enumerate(benefits):
        bp = stagger(local_t, i, 0.3, 1.5, 0.25, "out_back")
        if bp > 0:
            bx = W*0.18 + i * W*0.31
            by = H*0.28
            # Card
            f.rect(bx-120, by-60, 240, 160, WHITE_FILL, alpha=0.95*bp)
            f.rect(bx-120, by-60, 240, 160, col, width=2, alpha=bp)
            # Stickman experto pequeño en cada card
            draw_stickman_pro(f, bx, by+10, scale=0.4*bp, alpha=bp, variant="expert", t=local_t)
            f.text_block(desc, bx, by+80, 24, 200, WHITE, weight="medium", align="m", line_h=1.35, alpha=bp)
    
    # Stickman experto central feliz
    draw_stickman_pro(f, W/2, H*0.75, scale=0.7*prog(local_t, 1, 2, "out_cubic"), 
                     alpha=prog(local_t, 1, 2, "out_cubic"), variant="expert", t=local_t)
    
    # Subtítulos
    for w_start, w_end, full, words in SCRIPT_WORDS:
        if w_start <= t <= w_end:
            draw_subtitles_word_by_word(f, t, words, W/2, H*0.92, size=36)
            break


def scene_transformacion(f, t, T):
    local_t = t - 37.0
    f.fill(BLACK)
    draw_bg_particles(f, t, 0.7)
    
    # Split screen ANTES / DESPUÉS con línea central animada
    trans_p = prog(local_t, 0, 4.5, "inout_cubic")
    
    cx = W/2
    # Línea central
    for y in range(0, H, 6):
        a = 0.5 * (0.5 + 0.5*math.sin(y*0.015 + local_t*3))
        f.line(cx, y, cx, y+3, mix(RED_ERR, VIOLET, trans_p), width=2, alpha=a)
    
    # ANTES (izquierda) - Principiante frustrado
    if trans_p < 1.0:
        left_alpha = lerp(1, 0, trans_p)
        if left_alpha > 0:
            draw_stickman_pro(f, W*0.28, H*0.5, scale=0.6, alpha=left_alpha, variant="beginner", 
                             t=local_t, tired_amount=1.0)
            f.text("ANTES", W*0.28, H*0.12, 30, RED_ERR, alpha=left_alpha, weight="bold", ls=3)
            f.text_block("Pelearte con\ncada escena", W*0.28, H*0.18, 22, 280, INK_DIM, weight="regular", align="m", line_h=1.4, alpha=left_alpha)
    
    # DESPUÉS (derecha) - Experto confiado
    if trans_p > 0.0:
        right_alpha = lerp(0, 1, trans_p)
        if right_alpha > 0:
            draw_stickman_pro(f, W*0.72, H*0.5, scale=0.7*right_alpha, alpha=right_alpha, variant="expert", t=local_t)
            f.text("DESPUÉS", W*0.72, H*0.12, 30, VIOLET, alpha=right_alpha, weight="bold", ls=3)
            f.text_block("Concentrarte en\ncontar historias", W*0.72, H*0.18, 22, 280, INK_DIM, weight="regular", align="m", line_h=1.4, alpha=right_alpha)
    
    # Partículas fluyendo izquierda → derecha
    if trans_p > 0.2:
        for i in range(12):
            fp = (local_t * 1.5 + i * 0.5) % 1
            px = lerp(W*0.28, W*0.72, fp)
            py = H*0.5 + math.sin(fp*6.28 + local_t*4) * 60
            f.circle(px, py, 5*(1-fp), GOLD, alpha=0.8*trans_p*(1-fp))
    
    # Subtítulos
    for w_start, w_end, full, words in SCRIPT_WORDS:
        if w_start <= t <= w_end:
            draw_subtitles_word_by_word(f, t, words, W/2, H*0.92, size=38)
            break


def scene_cta(f, t, T):
    local_t = t - 41.5
    f.fill(BLACK)
    draw_bg_particles(f, t, 0.8)
    
    # Logo FlowForge grande
    logo_p = prog(local_t, 0, 1.5, "out_back")
    if logo_p > 0:
        lx, ly = W/2, H*0.28
        size = 70 * logo_p
        f.polygon([(lx, ly-size), (lx+size, ly), (lx, ly+size), (lx-size, ly)], WHITE_FILL, alpha=logo_p)
        f.polygon([(lx-size, ly), (lx, ly+size), (lx, ly+size*2), (lx-size*2, ly+size)], WHITE_FILL, alpha=logo_p*0.7)
        f.polygon([(lx, ly-size), (lx+size, ly), (lx+size, ly+size), (lx, ly)], WHITE_FILL, alpha=logo_p*0.5)
        # Outline
        f.line(lx, ly-size, lx+size, ly, GOLD, width=4, alpha=logo_p)
        f.line(lx+size, ly, lx, ly+size, GOLD, width=4, alpha=logo_p)
        f.line(lx, ly+size, lx-size, ly, GOLD, width=4, alpha=logo_p)
        f.line(lx-size, ly, lx, ly-size, GOLD, width=4, alpha=logo_p)
        # Sparkles
        for i in range(8):
            sp_ang = local_t*2 + i*0.78
            sx = lx + (85+15*math.sin(local_t+i)) * math.cos(sp_ang)
            sy = ly + (85+15*math.sin(local_t+i)) * math.sin(sp_ang)
            f.circle(sx, sy, 6*pulse(local_t*1.5+i, 1, 0.3, 1), GOLD, alpha=logo_p)
    
    # Nombre
    name_p = prog(local_t, 0.8, 1.0, "out_cubic")
    f.text("FlowForge", W/2, H*0.45, 56*name_p, GOLD, alpha=name_p, weight="bold", scale=name_p, 
           shadow=(0, 8, 24, 0.5), ls=2)
    
    # Tagline
    tag_p = prog(local_t, 1.5, 1.0, "out_cubic")
    f.text("Tu producción con IA puede ir mucho más allá", W/2, H*0.55, 28*tag_p, INK_DIM, alpha=tag_p, weight="light", ls=1.0)
    
    # Botón CTA
    btn_p = prog(local_t, 2.0, 1.0, "spring")
    if btn_p > 0:
        bx, by = W/2, H*0.68
        bw, bh = 360*btn_p, 65*btn_p
        f.rect(bx-bw/2, by-bh/2, bw, bh, VIOLET, radius=32, alpha=btn_p, shadow=(0, 12, 40, 0.5*btn_p))
        sweep = (local_t * 0.6) % 1
        sx = bx - bw/2 + sweep * bw
        f.line(sx, by-bh/2, sx, by+bh/2, WHITE, width=4, alpha=0.3*btn_p)
        f.text("CONOCER FLOWFORGE", bx, by+2, 26*btn_p, WHITE, alpha=btn_p, weight="bold", ls=1)
    
    # Stickman experto celebrando
    draw_stickman_pro(f, W/2, H*0.85, scale=0.5*prog(local_t, 1, 1.5, "out_cubic"), 
                     alpha=prog(local_t, 1, 1.5, "out_cubic"), variant="expert", t=local_t)
    
    # Subtítulos
    for w_start, w_end, full, words in SCRIPT_WORDS:
        if w_start <= t <= w_end:
            draw_subtitles_word_by_word(f, t, words, W/2, H*0.92, size=36)
            break


# ─── SECUENCIA MAESTRA ─────────────────────────────────────────
def make_master_scene():
    scene_funcs = []
    for name, start, end in SCENES:
        func = globals()[f"scene_{name}"]
        scene_funcs.append((end - start, func))
    master, total = sequence(scene_funcs, xfade=0.35, kind="fade")
    return master, total


master_scene, TOTAL_DURATION = make_master_scene()

# ─── ENTRY POINT ───────────────────────────────────────────────
if __name__ == "__main__":
    print(f"FlowForge Stickman PRO - {TOTAL_DURATION:.1f}s @ {FPS}fps ({W}x{H}) 9:16")
    print(f"Escenas: {[n for n,_,_ in SCENES]}")
    
    # Generar SRT y Voice Direction
    srt_content = generate_word_srt()
    with open("output/flowforge_subtitles_word.srt", "w", encoding="utf-8") as f:
        f.write(srt_content)
    with open("output/voice_direction.ssml", "w", encoding="utf-8") as f:
        f.write(VOICE_SSML)
    with open("output/voice_direction.txt", "w", encoding="utf-8") as f:
        f.write("""ELEVENLABS VOICE DIRECTION
=========================
Model: Eleven Multilingual v2
Voice: Male, 30-35, Professional, Warm, Deep
Settings: Stability=0.35, Similarity=0.85, Style=0.15, Speaker Boost=ON

KEY DIRECTIONS:
1. HOOK (0:00-0:04.5): FRUSTRACIÓN REAL. Voz tensa, "perfecta…" con micro-quiebre.
   PAUSA EXACTA 0.85s después de "perfecta…"
   ENFATIZAR "otra persona" con pitch +3%, rate 0.85, volume +10%

2. IDENTIFICACIÓN (4.5-11): EMPATÍA CERCANA. Como hablando a un amigo.
   "Una y otra vez" con cansancio resignado.

3. AMPLIFICACIÓN (11-19): PESO, PREOCUPACIÓN. Grave, pausado.

4. SOLUCIÓN (19-28): AUTORIDAD CONFIABLE. Clara, profesional, "FlowForge" con orgullo.

5. BENEFICIOS (28-37): ENERGÍA POSITIVA. Más rápido, claro, sonríe con la voz.

6. TRANSFORMACIÓN (37-41.5): INSPIRACIÓN, LIBERACIÓN. Pitch +1%, "contar historias" = climax emocional.

7. CTA (41.5-45): DIRECTO, ACCIÓN. "Conoce FlowForge" = comando. Final seguro.

OUTPUT: 48kHz WAV + MP3 320kbps. Normalize -14 LUFS.
""")
    
    cli(master_scene, W, H, fps=FPS, duration=TOTAL_DURATION)