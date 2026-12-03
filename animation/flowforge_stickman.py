#!/usr/bin/env python3
"""
FlowForge - Animación Promocional Stickman (45s)
Estilo: 2D minimalista, stickman sin rostro (ojos/boca/nariz)
Voz: Hombre, natural, profesional (estilo ElevenLabs)
Fondo: Detalle alto, gradientes profundos, partículas sutiles
"""

import math, os, sys, random
# Add the video-studio scripts directory to path
VIDEO_STUDIO_SCRIPTS = r"C:\Users\LENOVO ESCRITORIO\.config\opencode\skills\video-studio\scripts"
sys.path.insert(0, VIDEO_STUDIO_SCRIPTS)
from vs_anim import *

# ─── CONFIGURACIÓN ──────────────────────────────────────────────
W, H = 1920, 1080          # 16:9 landscape (YouTube/presentaciones)
FPS = 30
DURATION = 45.0            # 45 segundos exactos

# Paleta premium - estilo FlowForge (violetas/índigos + acento dorado)
BG_DEEP      = "#080a14"
BG_MID       = "#101428"
BG_SURFACE   = "#181c38"
INK          = "#f0f2fa"
INK_DIM      = "#9aa3c8"
ACCENT_GOLD  = "#ffb84d"
ACCENT_GOLD2 = "#ffd18a"
ACCENT_VIOLET = "#7c5cff"
ACCENT_BLUE  = "#4da3ff"
WHITE        = "#ffffff"

# Semilla para partículas consistentes
random.seed(42)
PARTICLES = [(random.random()*W, random.random()*H, random.uniform(0.3, 1.2), random.uniform(0.15, 0.45), random.uniform(0, 6.28)) for _ in range(80)]

# ─── TIMING POR ESCENA (basado en el guion) ─────────────────────
SCENES = [
    ("hook",        0.00,  4.00),   # "La escena 1 quedó perfecta… la escena 2 convirtió a tu protagonista en otra persona"
    ("identificacion", 4.00, 10.00), # "Y ahora tienes que repetir el prompt, cambiar referencias, regenerar imágenes y volver a empezar. Una y otra vez."
    ("amplificacion",  10.00, 18.00),# "Mientras tanto, tus escenas se acumulan, tus archivos se desordenan y producir un solo vídeo empieza a consumir horas."
    ("solucion",      18.00, 27.00), # "Por eso existe FlowForge: una herramienta diseñada para automatizar y organizar tu producción con IA. Genera tus escenas, administra tus archivos y mantén tus proyectos bajo control desde un mismo lugar."
    ("beneficios",    27.00, 36.00), # "Organiza tus generaciones automáticamente, trabaja con referencias de personajes para mantener su continuidad y dedica menos tiempo a tareas repetitivas."
    ("transformacion",36.00, 41.00), # "Deja de pelearte con cada escena y empieza a concentrarte en lo que realmente importa: contar historias."
    ("cta",           41.00, 45.00), # "Conoce FlowForge. Tu producción con IA puede ir mucho más allá."
]

# ─── TEXTO DEL GUION (para sincronización) ──────────────────────
SCRIPT_TEXT = {
    "hook": "La escena 1 quedó perfecta… la escena 2 convirtió a tu protagonista en otra persona",
    "identificacion": "Y ahora tienes que repetir el prompt, cambiar referencias, regenerar imágenes y volver a empezar. Una y otra vez.",
    "amplificacion": "Mientras tanto, tus escenas se acumulan, tus archivos se desordenan y producir un solo vídeo empieza a consumir horas.",
    "solucion": "Por eso existe FlowForge: una herramienta diseñada para automatizar y organizar tu producción con IA. Genera tus escenas, administra tus archivos y mantén tus proyectos bajo control desde un mismo lugar.",
    "beneficios": "Organiza tus generaciones automáticamente, trabaja con referencias de personajes para mantener su continuidad y dedica menos tiempo a tareas repetitivas.",
    "transformacion": "Deja de pelearte con cada escena y empieza a concentrarte en lo que realmente importa: contar historias.",
    "cta": "Conoce FlowForge. Tu producción con IA puede ir mucho más allá.",
}

# ─── FUNCIONES AUXILIARES STICKMAN ──────────────────────────────

def draw_stickman(f, cx, cy, scale=1.0, alpha=1.0, pose="idle", t=0, color=INK):
    """
    Dibuja un stickman minimalista sin rostro.
    pose: "idle", "think", "work", "frustrated", "happy", "walk", "present", "celebrate"
    """
    s = scale
    # Colores con alpha
    c = color
    a = alpha
    
    # Centro de la cabeza
    head_r = 28 * s
    head_y = cy - 70 * s
    
    # ─── CUERPO ──────────────────────────────────────────────
    # Torso
    shoulder_y = head_y + head_r + 8 * s
    hip_y = shoulder_y + 55 * s
    
    # Hombros y caderas (ligeramente animados)
    shoulder_w = 35 * s
    hip_w = 28 * s
    
    if pose == "walk":
        # Caminar: hombros y caderas contrapuestos
        sw = math.sin(t * 4) * 8 * s
        hw = -math.sin(t * 4) * 6 * s
        shoulder_w += sw
        hip_w += hw
    elif pose == "frustrated":
        shoulder_w += math.sin(t * 8) * 4 * s
    elif pose == "celebrate":
        shoulder_w += pulse(t, 0.5, 0, 12 * s)
    
    # Línea del torso
    f.line(cx, shoulder_y, cx, hip_y, c, width=int(3*s), alpha=a)
    
    # Hombros
    f.line(cx - shoulder_w, shoulder_y, cx + shoulder_w, shoulder_y, c, width=int(3*s), alpha=a)
    # Caderas
    f.line(cx - hip_w, hip_y, cx + hip_w, hip_y, c, width=int(2*s), alpha=a)
    
    # ─── BRAZOS ──────────────────────────────────────────────
    elbow_len = 38 * s
    hand_len = 30 * s
    
    if pose == "idle":
        # Brazos caídos relajados
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (l_shoulder[0] - 10*s, shoulder_y + elbow_len)
        r_elbow = (r_shoulder[0] + 10*s, shoulder_y + elbow_len)
        l_hand = (l_elbow[0] - 5*s, l_elbow[1] + hand_len)
        r_hand = (r_elbow[0] + 5*s, r_elbow[1] + hand_len)
    elif pose == "think":
        # Mano en barbilla
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (l_shoulder[0] - 15*s, shoulder_y + 20*s)
        r_elbow = (cx + 5*s, head_y - 5*s)
        l_hand = (l_elbow[0] - 10*s, l_elbow[1] + 15*s)
        r_hand = (cx + 15*s, head_y - 15*s)
    elif pose == "work":
        # Escribiendo/tecleando
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (cx - 30*s, shoulder_y + 30*s)
        r_elbow = (cx + 30*s, shoulder_y + 30*s)
        l_hand = (cx - 40*s + math.sin(t*12)*5*s, l_elbow[1] + 10*s)
        r_hand = (cx + 40*s + math.sin(t*12+1)*5*s, r_elbow[1] + 10*s)
    elif pose == "frustrated":
        # Brazos cruzados o en la cabeza
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (cx - 10*s, head_y + 10*s)
        r_elbow = (cx + 10*s, head_y + 10*s)
        l_hand = (cx - 30*s, head_y)
        r_hand = (cx + 30*s, head_y)
    elif pose == "present":
        # Presentando (brazo extendido)
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (l_shoulder[0] - 10*s, shoulder_y + elbow_len)
        r_elbow = (cx + 80*s, shoulder_y + 10*s)
        l_hand = (l_elbow[0] - 5*s, l_elbow[1] + hand_len)
        r_hand = (cx + 110*s, shoulder_y)
    elif pose == "celebrate":
        # Brazos arriba
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (cx - 60*s, shoulder_y - 20*s)
        r_elbow = (cx + 60*s, shoulder_y - 20*s)
        l_hand = (cx - 80*s, shoulder_y - 50*s)
        r_hand = (cx + 80*s, shoulder_y - 50*s)
    elif pose == "walk":
        # Brazos oscilando
        arm_swing = math.sin(t * 4) * 25 * s
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (l_shoulder[0] - arm_swing, shoulder_y + elbow_len)
        r_elbow = (r_shoulder[0] + arm_swing, shoulder_y + elbow_len)
        l_hand = (l_elbow[0], l_elbow[1] + hand_len)
        r_hand = (r_elbow[0], r_elbow[1] + hand_len)
    else:
        # Default idle
        l_shoulder = (cx - shoulder_w, shoulder_y)
        r_shoulder = (cx + shoulder_w, shoulder_y)
        l_elbow = (l_shoulder[0] - 10*s, shoulder_y + elbow_len)
        r_elbow = (r_shoulder[0] + 10*s, shoulder_y + elbow_len)
        l_hand = (l_elbow[0] - 5*s, l_elbow[1] + hand_len)
        r_hand = (r_elbow[0] + 5*s, r_elbow[1] + hand_len)
    
    # Dibujar brazos (líneas)
    f.line(l_shoulder[0], l_shoulder[1], l_elbow[0], l_elbow[1], c, width=int(3*s), alpha=a)
    f.line(r_shoulder[0], r_shoulder[1], r_elbow[0], r_elbow[1], c, width=int(3*s), alpha=a)
    f.line(l_elbow[0], l_elbow[1], l_hand[0], l_hand[1], c, width=int(3*s), alpha=a)
    f.line(r_elbow[0], r_elbow[1], r_hand[0], r_hand[1], c, width=int(3*s), alpha=a)
    # Manos (círculos pequeños)
    f.circle(l_hand[0], l_hand[1], 5*s, c, alpha=a)
    f.circle(r_hand[0], r_hand[1], 5*s, c, alpha=a)
    
    # ─── PIERNAS ─────────────────────────────────────────────
    thigh_len = 45 * s
    calf_len = 42 * s
    
    if pose == "walk":
        # Caminando
        leg_phase = math.sin(t * 4)
        l_hip = (cx - hip_w, hip_y)
        r_hip = (cx + hip_w, hip_y)
        l_knee = (l_hip[0] - leg_phase*10*s, hip_y + thigh_len)
        r_knee = (r_hip[0] + leg_phase*10*s, hip_y + thigh_len)
        l_ankle = (l_knee[0] - leg_phase*5*s, l_knee[1] + calf_len)
        r_ankle = (r_knee[0] + leg_phase*5*s, r_knee[1] + calf_len)
    elif pose == "celebrate":
        # Piernas separadas, saltando
        l_hip = (cx - hip_w, hip_y)
        r_hip = (cx + hip_w, hip_y)
        jump = pulse(t, 0.5, 0, 15*s)
        l_knee = (l_hip[0] - 15*s, hip_y + thigh_len - jump)
        r_knee = (r_hip[0] + 15*s, hip_y + thigh_len - jump)
        l_ankle = (l_knee[0] - 10*s, l_knee[1] + calf_len)
        r_ankle = (r_knee[0] + 10*s, r_knee[1] + calf_len)
    else:
        # Quieto
        l_hip = (cx - hip_w, hip_y)
        r_hip = (cx + hip_w, hip_y)
        l_knee = (l_hip[0], hip_y + thigh_len)
        r_knee = (r_hip[0], hip_y + thigh_len)
        l_ankle = (l_knee[0], l_knee[1] + calf_len)
        r_ankle = (r_knee[0], r_knee[1] + calf_len)
    
    f.line(l_hip[0], l_hip[1], l_knee[0], l_knee[1], c, width=int(3*s), alpha=a)
    f.line(r_hip[0], r_hip[1], r_knee[0], r_knee[1], c, width=int(3*s), alpha=a)
    f.line(l_knee[0], l_knee[1], l_ankle[0], l_ankle[1], c, width=int(3*s), alpha=a)
    f.line(r_knee[0], r_knee[1], r_ankle[0], r_ankle[1], c, width=int(3*s), alpha=a)
    # Pies
    f.line(l_ankle[0] - 10*s, l_ankle[1], l_ankle[0] + 10*s, l_ankle[1], c, width=int(3*s), alpha=a)
    f.line(r_ankle[0] - 10*s, r_ankle[1], r_ankle[0] + 10*s, r_ankle[1], c, width=int(3*s), alpha=a)
    
    # ─── CABEZA (círculo simple, SIN rostro) ─────────────────
    f.circle(cx, head_y, head_r, c, alpha=a)
    # Contorno sutil
    f.circle(cx, head_y, head_r, c, width=int(1*s), alpha=a*0.3)


def draw_bg_particles(f, t, alpha=1.0):
    """Partículas de fondo sutiles flotando"""
    for x, y, size, speed, phase in PARTICLES:
        # Movimiento orbital lento
        px = x + math.sin(t * 0.15 + phase) * 40
        py = y + math.cos(t * 0.12 + phase) * 30
        # Parpadeo suave
        a = alpha * (0.3 + 0.7 * (math.sin(t * speed + phase) + 1) / 2)
        f.circle(px, py, size, ACCENT_GOLD, alpha=a)


def draw_typing_indicator(f, cx, cy, t, alpha=1.0):
    """Indicador de 'escribiendo' con tres puntos"""
    for i in range(3):
        p = (math.sin(t * 3 + i * 0.8) + 1) / 2
        y_off = -p * 8
        f.circle(cx - 12 + i * 12, cy + y_off, 3, ACCENT_GOLD, alpha=alpha * (0.4 + 0.6 * p))


def kinetic_text_block(f, text, cx, y_start, t, start_delay, duration, size=48, color=INK, weight="regular", line_gap=1.3, max_w=None):
    """Texto que aparece palabra por palabra o línea por línea"""
    words = text.split()
    if max_w:
        lines = f.wrap(text, size, max_w, weight)
    else:
        lines = [text]
    
    for li, line in enumerate(lines):
        line_words = line.split()
        x = cx
        if len(line_words) > 1:
            widths = [f.text_width(w, size, weight) for w in line_words]
            total_w = sum(widths) + (len(widths)-1) * f.text_width(" ", size, weight)
            x = cx - total_w / 2
        
        for wi, word in enumerate(line_words):
            w_idx = li * 10 + wi  # índice global aproximado
            p = stagger(t, w_idx, start_delay, duration, gap=0.06, e="spring")
            a = min(1, p * 1.5)
            scl = lerp(0.85, 1, p)
            f.text(word, x, y_start + li * size * line_gap + (1-p)*30, size, color, weight, anchor="lm" if len(line_words)>1 else "mm", alpha=a, scale=scl, shadow=(0, 4, 12, 0.3))
            if len(line_words) > 1:
                x += f.text_width(word, size, weight) * scl + f.text_width(" ", size, weight)


def scene_hook(f, t, T):
    """0:00-0:04 - Hook: La escena 1 quedó perfecta… la escena 2 convirtió a tu protagonista en otra persona"""
    local_t = t
    f.radial(BG_MID, BG_DEEP, W/2, H*0.35, W*0.9)
    draw_bg_particles(f, t, 0.4)
    
    # Stickman mirando dos "pantallas" (rectángulos) - escena 1 perfecta, escena 2 distorsionada
    cx1, cx2 = W*0.3, W*0.7
    cy = H*0.5
    
    # Pantalla 1 (escena 1 - perfecta)
    p1 = prog(local_t, 0.2, 0.8, "out_cubic")
    if p1 > 0:
        # Marco pantalla 1
        sw, sh = 300*p1, 170*p1
        f.rect(cx1-sw/2, cy-sh/2, sw, sh, INK, radius=12, alpha=0.1*p1, outline=ACCENT_GOLD, width=2)
        # Contenido: personaje consistente (stickman pequeño)
        draw_stickman(f, cx1, cy, scale=0.4, alpha=0.8*p1, pose="happy", t=local_t, color=ACCENT_GOLD)
        f.text("Escena 1 ✓", cx1, cy+sh/2+25, 28, ACCENT_GOLD, alpha=p1, weight="medium")
    
    # Pantalla 2 (escena 2 - distorsionada)
    p2 = prog(local_t, 1.0, 1.0, "out_cubic")
    if p2 > 0:
        sw, sh = 300*p2, 170*p2
        f.rect(cx2-sw/2, cy-sh/2, sw, sh, INK, radius=12, alpha=0.1*p2, outline="#ff6b6b", width=2)
        # Stickman distorsionado (diferente color/pose)
        draw_stickman(f, cx2, cy, scale=0.4, alpha=0.8*p2, pose="frustrated", t=local_t, color="#ff6b6b")
        # Efecto glitch en pantalla 2
        if p2 > 0.5:
            for i in range(3):
                gx = cx2 + random.uniform(-10, 10)
                gy = cy + random.uniform(-10, 10)
                f.line(gx-20, gy, gx+20, gy, "#ff6b6b", width=1, alpha=0.5*p2)
        f.text("Escena 2 ✗", cx2, cy+sh/2+25, 28, "#ff6b6b", alpha=p2, weight="medium")
    
    # Flecha entre pantallas
    parrow = prog(local_t, 1.5, 0.8, "out_elastic")
    if parrow > 0:
        f.line(cx1+160, cy, cx2-160, cy, INK_DIM, width=2, alpha=parrow*0.5, p=parrow)
        f.text("≠", W/2, cy-20, 40, ACCENT_GOLD, alpha=parrow, scale=parrow)
    
    # Texto kinetic (hook)
    kinetic_text_block(f, SCRIPT_TEXT["hook"], W/2, H*0.82, local_t, 0.5, 3.0, size=38, color=INK, max_w=W*0.85, line_gap=1.4)


def scene_identificacion(f, t, T):
    """0:04-0:10 - Identificación: Repetir prompt, cambiar referencias, regenerar..."""
    local_t = t - 4.0
    f.radial(BG_MID, BG_DEEP, W/2, H*0.35, W*0.9)
    draw_bg_particles(f, t, 0.4)
    
    cx = W/2
    cy = H*0.42
    
    # Stickman frustrado frente a una pila de "prompts" que se repiten
    pose_p = prog(local_t, 0, 1, "out_cubic")
    draw_stickman(f, cx, cy, scale=0.7, alpha=pose_p, pose="frustrated", t=local_t, color=INK)
    
    # Pila de papeles/prompts animada
    npapers = 6
    for i in range(npapers):
        pp = stagger(local_t, i, 0.5, 1.5, 0.15, "out_back")
        if pp > 0:
            px = cx + random.uniform(-30, 30) * (1-pp)
            py = cy + 100 + i * 18 * pp
            angle = random.uniform(-0.15, 0.15) * (1-pp)
            w, h = 220*pp, 32*pp
            # Sombra
            f.rect(px-w/2+3, py-h/2+3, w, h, "#000", radius=4, alpha=0.2*pp)
            # Papel
            f.rect(px-w/2, py-h/2, w, h, BG_SURFACE, radius=4, alpha=pp, outline=INK_DIM, width=1)
            # Texto simulado en el papel
            f.line(px-w/2+15, py-5, px+w/2-15, py-5, INK_DIM, width=1, alpha=0.5*pp)
            f.line(px-w/2+15, py+5, px+w/2-15, py+5, INK_DIM, width=1, alpha=0.3*pp)
            # Etiqueta "REPETIR"
            if i == 0 and pp > 0.8:
                f.text("REPETIR", px, py+h/2+18, 22, "#ff6b6b", alpha=pp, weight="bold")
    
    # Icono de "bucle infinito" sobre la cabeza
    loop_p = prog(local_t, 1.0, 2.0, "out_cubic")
    if loop_p > 0:
        loop_cx = cx
        loop_cy = cy - 120
        f.arc(loop_cx, loop_cy, 25, -90, -90+360*loop_p, ACCENT_GOLD, width=3, alpha=loop_p)
        # Punta de flecha
        ang = -90 + 360*loop_p
        ax = loop_cx + 25 * math.cos(math.radians(ang))
        ay = loop_cy + 25 * math.sin(math.radians(ang))
        f.line(ax, ay, ax + 8*math.cos(math.radians(ang+30)), ay + 8*math.sin(math.radians(ang+30)), ACCENT_GOLD, width=3, alpha=loop_p)
        f.line(ax, ay, ax + 8*math.cos(math.radians(ang-30)), ay + 8*math.sin(math.radians(ang-30)), ACCENT_GOLD, width=3, alpha=loop_p)
    
    # Texto kinetic
    kinetic_text_block(f, SCRIPT_TEXT["identificacion"], W/2, H*0.82, local_t, 0.3, 5.5, size=36, color=INK, max_w=W*0.85, line_gap=1.4)


def scene_amplificacion(f, t, T):
    """0:10-0:18 - Amplificación: Escenas acumuladas, archivos desordenados, horas consumidas"""
    local_t = t - 10.0
    f.radial(BG_MID, BG_DEEP, W/2, H*0.35, W*0.9)
    draw_bg_particles(f, t, 0.5)
    
    # Stickman abrumado, rodeado de caos
    cx = W/2
    cy = H*0.45
    draw_stickman(f, cx, cy, scale=0.65, alpha=1, pose="frustrated", t=local_t, color=INK)
    
    # Archivos/esparcidos alrededor (caos)
    nfiles = 12
    for i in range(nfiles):
        angle = i * (360/nfiles) + local_t * 10
        r = 180 + 60 * math.sin(local_t * 0.7 + i)
        fx = cx + r * math.cos(math.radians(angle))
        fy = cy + r * 0.6 * math.sin(math.radians(angle))
        
        fp = stagger(local_t, i, 0.3, 3.0, 0.1, "out_cubic")
        if fp > 0:
            w, h = 120*fp, 80*fp
            rot = math.sin(local_t*2 + i) * 0.3 * fp
            f.rect(fx-w/2, fy-h/2, w, h, BG_SURFACE, radius=6, alpha=0.8*fp, 
                   outline=ACCENT_GOLD if i%3==0 else INK_DIM, width=1, rotate=rot)
            # Mini stickman en algunos archivos (representando personajes inconsistentes)
            if i % 4 == 0 and fp > 0.6:
                draw_stickman(f, fx, fy, scale=0.2, alpha=0.6*fp, pose="idle", t=local_t, color="#ff6b6b")
    
    # Reloj de arena / tiempo consumiéndose arriba
    clock_p = prog(local_t, 0.5, 2.0, "out_cubic")
    if clock_p > 0:
        clx, cly = W*0.9, H*0.15
        # Marco reloj
        f.circle(clx, cly, 40, INK_DIM, width=2, alpha=clock_p)
        # Aguja moviéndose rápido
        ang = -90 + local_t * 180
        f.line(clx, cly, clx + 30*math.cos(math.radians(ang)), cly + 30*math.sin(math.radians(ang)), ACCENT_GOLD, width=3, alpha=clock_p)
        f.text("HORAS", clx, cly+60, 20, INK_DIM, alpha=clock_p, weight="medium")
    
    # Texto kinetic
    kinetic_text_block(f, SCRIPT_TEXT["amplificacion"], W/2, H*0.82, local_t, 0.5, 5.0, size=36, color=INK, max_w=W*0.85, line_gap=1.4)


def scene_solucion(f, t, T):
    """0:18-0:27 - Solución: Presentación de FlowForge"""
    local_t = t - 18.0
    # Transición de fondo: de caótico a ordenado/limpio
    bg_mix = prog(local_t, 0, 2.0, "inout_cubic")
    f.radial(mix(BG_MID, "#0a1830", bg_mix), mix(BG_DEEP, "#051020", bg_mix), W/2, H*0.35, W*0.9)
    draw_bg_particles(f, t, 0.6)
    
    # Stickman central - de frustrado a tranquilo/confiado
    cx = W/2
    cy = H*0.45
    pose_trans = "frustrated" if local_t < 2 else ("think" if local_t < 4 else "present")
    draw_stickman(f, cx, cy, scale=0.8, alpha=1, pose=pose_trans, t=local_t, color=INK)
    
    # Logo/Icono FlowForge apareciendo (representado como un cubo/gear brillante)
    logo_p = prog(local_t, 1.0, 1.5, "out_back")
    if logo_p > 0:
        lx, ly = W*0.5, H*0.18
        # Cubo isométrico simple
        size = 50 * logo_p
        # Caras del cubo (solo fill, outline se dibuja con líneas)
        # Cara superior
        f.polygon([(lx, ly-size), (lx+size, ly), (lx, ly+size), (lx-size, ly)], 
                  ACCENT_VIOLET, alpha=0.9*logo_p)
        # Cara lateral izquierda
        f.polygon([(lx-size, ly), (lx, ly+size), (lx, ly+size*2), (lx-size*2, ly+size)], 
                  ACCENT_BLUE, alpha=0.7*logo_p)
        # Cara lateral derecha
        f.polygon([(lx, ly-size), (lx+size, ly), (lx+size, ly+size), (lx, ly)], 
                  ACCENT_VIOLET, alpha=0.5*logo_p)
        # Outline del cubo (líneas)
        f.line(lx, ly-size, lx+size, ly, ACCENT_GOLD, width=2, alpha=logo_p)
        f.line(lx+size, ly, lx, ly+size, ACCENT_GOLD, width=2, alpha=logo_p)
        f.line(lx, ly+size, lx-size, ly, ACCENT_GOLD, width=2, alpha=logo_p)
        f.line(lx-size, ly, lx, ly-size, ACCENT_GOLD, width=2, alpha=logo_p)
        f.line(lx-size, ly, lx-size*2, ly+size, ACCENT_GOLD, width=2, alpha=logo_p*0.7)
        f.line(lx, ly+size, lx, ly+size*2, ACCENT_GOLD, width=2, alpha=logo_p*0.7)
        f.line(lx+size, ly, lx+size, ly+size, ACCENT_GOLD, width=2, alpha=logo_p*0.7)
        f.line(lx, ly, lx, ly+size, ACCENT_GOLD, width=2, alpha=logo_p*0.5)
        # Sparkle
        for i in range(4):
            sp_ang = local_t*3 + i*1.57
            sx = lx + 70 * math.cos(sp_ang)
            sy = ly + 70 * math.sin(sp_ang)
            f.circle(sx, sy, 4*pulse(local_t*2+i, 1, 0.5, 1), ACCENT_GOLD, alpha=logo_p)
        f.text("FlowForge", lx, ly+size+30, 36, ACCENT_GOLD, alpha=logo_p, weight="bold", shadow=(0,4,12,0.4))
    
    # Elementos de UI flotando alrededor (automatización, organización, control)
    ui_elements = [
        ("⚙", "Automatiza", ACCENT_VIOLET),
        ("📁", "Organiza", ACCENT_BLUE),
        ("🎛", "Controla", ACCENT_GOLD),
    ]
    for i, (icon, label, col) in enumerate(ui_elements):
        ep = stagger(local_t, i, 2.5, 1.0, 0.2, "out_back")
        if ep > 0:
            ex = cx + (i-1) * 280
            ey = cy + 160
            # Card
            f.rect(ex-100, ey-50, 200, 100, BG_SURFACE, radius=16, alpha=0.9*ep, outline=col, width=2)
            f.text(icon, ex, ey-15, 40, col, alpha=ep)
            f.text(label, ex, ey+25, 24, INK, alpha=ep, weight="medium")
    
    # Texto kinetic
    kinetic_text_block(f, SCRIPT_TEXT["solucion"], W/2, H*0.78, local_t, 0.8, 6.0, size=34, color=INK, max_w=W*0.85, line_gap=1.45)


def scene_beneficios(f, t, T):
    """0:27-0:36 - Beneficios: 3 pilares visuales"""
    local_t = t - 27.0
    f.radial("#0a1830", "#051020", W/2, H*0.35, W*0.9)
    draw_bg_particles(f, t, 0.6)
    
    # 3 columnas de beneficios
    benefits = [
        ("📋", "Generaciones\nautomáticas", "Organiza tus\ngeneraciones\nautomáticamente", ACCENT_VIOLET),
        ("👤", "Referencias de\npersonajes", "Mantén la\ncontinuidad de\ntus personajes", ACCENT_BLUE),
        ("⚡", "Menos tareas\nrepetitivas", "Dedica tiempo a\nlo que importa:\ncrear", ACCENT_GOLD),
    ]
    
    for i, (icon, title, desc, col) in enumerate(benefits):
        bp = stagger(local_t, i, 0.3, 1.2, 0.25, "out_back")
        if bp > 0:
            bx = W*0.18 + i * W*0.31
            by = H*0.3
            # Card principal
            f.rect(bx-140, by-80, 280, 220, BG_SURFACE, radius=20, alpha=0.95*bp, outline=col, width=2)
            # Icono grande
            f.text(icon, bx, by-50, 60, col, alpha=bp, scale=bp)
            # Título (multi-line con text_block)
            f.text_block(title, bx, by+30, 28, 240, INK, weight="bold", align="m", line_h=1.3, alpha=bp)
            # Descripción (multi-line con text_block)
            f.text_block(desc, bx, by+90, 22, 240, INK_DIM, weight="regular", align="m", line_h=1.35, alpha=bp*0.9)
            # Barra de progreso decorativa
            f.line(bx-100, by+150, bx+100, by+150, col, width=4, alpha=bp, p=prog(local_t, 0.5+i*0.3, 2.0, "out_cubic"))
    
    # Stickman feliz en el centro, interactuando
    cx, cy = W/2, H*0.75
    draw_stickman(f, cx, cy, scale=0.6, alpha=prog(local_t, 1, 2, "out_cubic"), pose="happy", t=local_t, color=INK)
    
    # Texto kinetic
    kinetic_text_block(f, SCRIPT_TEXT["beneficios"], W/2, H*0.9, local_t, 0.5, 5.0, size=34, color=INK, max_w=W*0.85, line_gap=1.45)


def scene_transformacion(f, t, T):
    """0:36-0:41 - Transformación: De pelearte a concentrarte en contar historias"""
    local_t = t - 36.0
    f.radial("#081428", "#040a14", W/2, H*0.35, W*0.9)
    draw_bg_particles(f, t, 0.7)
    
    # Transición visual: "ANTES" (caos) → "DESPUÉS" (flujo limpio)
    trans_p = prog(local_t, 0, 5.0, "inout_cubic")
    
    # LÍNEA DIVISORIA central animada
    cx = W/2
    # Lado izquierdo (ANTES - rojo/caos)
    f.rect(0, 0, cx, H, "#1a0a0a", alpha=lerp(0.3, 0, trans_p))
    # Lado derecho (DESPUÉS - violeta/orden)
    f.rect(cx, 0, cx, H, "#100a28", alpha=lerp(0, 0.3, trans_p))
    # Línea central con gradiente
    for y in range(0, H, 4):
        a = lerp(0.1, 0.6, trans_p) * (0.5 + 0.5*math.sin(y*0.02 + local_t))
        f.line(cx, y, cx, y+2, mix("#ff6b6b", ACCENT_VIOLET, trans_p), width=2, alpha=a)
    
    # Etiquetas ANTES / DESPUÉS
    f.text("ANTES", W*0.25, H*0.12, 36, "#ff6b6b", alpha=lerp(1, 0, trans_p), weight="bold", ls=4)
    f.text_block("Pelearte con\ncada escena", W*0.25, H*0.2, 24, 300, INK_DIM, weight="regular", align="m", line_h=1.4, alpha=lerp(1, 0, trans_p))
    
    f.text("DESPUÉS", W*0.75, H*0.12, 36, ACCENT_VIOLET, alpha=lerp(0, 1, trans_p), weight="bold", ls=4)
    f.text_block("Concentrarte en\ncontar historias", W*0.75, H*0.2, 24, 300, INK_DIM, weight="regular", align="m", line_h=1.4, alpha=lerp(0, 1, trans_p))
    
    # Stickman transformándose: de frustrado (izq) a feliz/creativo (der)
    # Izquierda
    draw_stickman(f, W*0.25, H*0.55, scale=0.6, alpha=lerp(1, 0, trans_p), pose="frustrated", t=local_t, color="#ff6b6b")
    # Derecha
    draw_stickman(f, W*0.75, H*0.55, scale=0.7, alpha=lerp(0, 1, trans_p), pose="celebrate", t=local_t, color=ACCENT_GOLD)
    
    # Partículas fluyendo de izquierda a derecha
    if trans_p > 0.3:
        for i in range(15):
            fp = (local_t * 2 + i * 0.4) % 1
            px = lerp(W*0.25, W*0.75, fp)
            py = H*0.55 + math.sin(fp*6.28 + local_t*3) * 40
            f.circle(px, py, 4*(1-fp), ACCENT_GOLD, alpha=0.8*trans_p*(1-fp))
    
    # Texto kinetic
    kinetic_text_block(f, SCRIPT_TEXT["transformacion"], W/2, H*0.82, local_t, 0.5, 4.0, size=38, color=INK, max_w=W*0.85, line_gap=1.4)


def scene_cta(f, t, T):
    """0:41-0:45 - CTA: Conoce FlowForge"""
    local_t = t - 41.0
    f.radial("#0a1830", "#051020", W/2, H*0.35, W*0.9)
    draw_bg_particles(f, t, 0.8)
    
    # Logo FlowForge grande central
    logo_p = prog(local_t, 0, 1.5, "out_back")
    if logo_p > 0:
        lx, ly = W/2, H*0.35
        size = 80 * logo_p
        # Cubo isométrico con brillo
        f.polygon([(lx, ly-size), (lx+size, ly), (lx, ly+size), (lx-size, ly)], 
                  ACCENT_VIOLET, alpha=logo_p)
        f.polygon([(lx-size, ly), (lx, ly+size), (lx, ly+size*2), (lx-size*2, ly+size)], 
                  ACCENT_BLUE, alpha=0.7*logo_p)
        f.polygon([(lx, ly-size), (lx+size, ly), (lx+size, ly+size), (lx, ly)], 
                  ACCENT_VIOLET, alpha=0.5*logo_p)
        # Outline del cubo
        f.line(lx, ly-size, lx+size, ly, ACCENT_GOLD, width=3, alpha=logo_p)
        f.line(lx+size, ly, lx, ly+size, ACCENT_GOLD, width=3, alpha=logo_p)
        f.line(lx, ly+size, lx-size, ly, ACCENT_GOLD, width=3, alpha=logo_p)
        f.line(lx-size, ly, lx, ly-size, ACCENT_GOLD, width=3, alpha=logo_p)
        f.line(lx-size, ly, lx-size*2, ly+size, ACCENT_GOLD, width=2, alpha=logo_p*0.7)
        f.line(lx, ly+size, lx, ly+size*2, ACCENT_GOLD, width=2, alpha=logo_p*0.7)
        f.line(lx+size, ly, lx+size, ly+size, ACCENT_GOLD, width=2, alpha=logo_p*0.7)
        f.line(lx, ly, lx, ly+size, ACCENT_GOLD, width=2, alpha=logo_p*0.5)
        # Sparkles orbitando
        for i in range(6):
            sp_ang = local_t*2 + i*1.05
            sx = lx + (90+20*math.sin(local_t+i)) * math.cos(sp_ang)
            sy = ly + (90+20*math.sin(local_t+i)) * math.sin(sp_ang)
            f.circle(sx, sy, 5*pulse(local_t*1.5+i, 1, 0.3, 1), ACCENT_GOLD, alpha=logo_p)
    
    # Nombre
    name_p = prog(local_t, 0.8, 1.0, "out_cubic")
    f.text("FlowForge", W/2, H*0.52, 64*name_p, ACCENT_GOLD, alpha=name_p, weight="bold", scale=name_p, 
           shadow=(0, 8, 24, 0.5), ls=2)
    
    # Tagline
    tag_p = prog(local_t, 1.5, 1.0, "out_cubic")
    f.text("Tu producción con IA puede ir mucho más allá", W/2, H*0.62, 32*tag_p, INK_DIM, alpha=tag_p, weight="light", ls=1.0)
    
    # Botón CTA animado
    btn_p = prog(local_t, 2.0, 1.0, "spring")
    if btn_p > 0:
        bx, by = W/2, H*0.75
        bw, bh = 380*btn_p, 70*btn_p
        # Fondo botón con gradiente
        f.rect(bx-bw/2, by-bh/2, bw, bh, ACCENT_VIOLET, radius=35, alpha=btn_p, 
               shadow=(0, 12, 40, 0.5*btn_p))
        # Brillo sweep
        sweep = (local_t * 0.5) % 1
        sx = bx - bw/2 + sweep * bw
        f.line(sx, by-bh/2, sx, by+bh/2, WHITE, width=3, alpha=0.3*btn_p)
        f.text("CONOCER FLOWFORGE", bx, by+2, 28*btn_p, WHITE, alpha=btn_p, weight="bold", ls=1)
    
    # Stickman celebrando abajo
    draw_stickman(f, W/2, H*0.9, scale=0.5, alpha=prog(local_t, 1, 1.5, "out_cubic"), pose="celebrate", t=local_t, color=ACCENT_GOLD)
    
    # Texto kinetic (CTA)
    kinetic_text_block(f, SCRIPT_TEXT["cta"], W/2, H*0.82, local_t, 0.3, 3.0, size=36, color=INK, max_w=W*0.85)


# ─── ESCENA MAESTRA CON SECUENCIA ───────────────────────────────

def make_scenes():
    """Crea la secuencia de escenas con transiciones"""
    scene_funcs = []
    
    for name, start, end in SCENES:
        func = globals()[f"scene_{name}"]
        scene_funcs.append((end - start, func))  # sequence espera (duración, func)
    
    # Usar sequence con crossfade suave
    master_scene, total_dur = sequence(scene_funcs, xfade=0.4, kind="fade")
    return master_scene, total_dur


master_scene, TOTAL_DURATION = make_scenes()

# ─── ENTRY POINT ────────────────────────────────────────────────

if __name__ == "__main__":
    print(f"FlowForge Stickman Promo - {TOTAL_DURATION:.1f}s @ {FPS}fps ({W}x{H})")
    print(f"   Escenas: {[name for name,_,_ in SCENES]}")
    cli(master_scene, W, H, fps=FPS, duration=TOTAL_DURATION)