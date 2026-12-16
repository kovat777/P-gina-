"""Renderiza historias en video vertical 1080x1920 con narración, música y animación.

Uso:
    python3 render.py ../guiones/01-titanic.txt            # un guion
    python3 render.py ../guiones/*.txt                     # todos
    python3 render.py --prueba ../guiones/01-titanic.txt   # solo 3 escenas, rápido

Requiere: ffmpeg, Pillow, numpy, piper-tts y una voz de piper (ver README).
"""
import argparse
import math
import os
import random
import re
import subprocess
import sys
import tempfile
import time
import wave
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import visuales as V  # noqa: E402

W, H, FPS = V.W, V.H, 30
SR = 44100
AQUI = os.path.dirname(os.path.abspath(__file__))
VOZ = os.environ.get("VOZ_PIPER", os.path.join(AQUI, "..", "voz", "es-mls_10246-low.onnx"))
DURACION_MINIMA = 305.0  # segundos (más de 5 minutos)

PALETAS = {
    # fondo1 (arriba), fondo2 (abajo), acento, acento2
    "hielo": ("#0b1d3a", "#030812", "#4fd1ff", "#a7f3ff"),
    "desierto": ("#3a1f0b", "#120802", "#ffb627", "#ff6b35"),
    "fuego": ("#3a0b0b", "#120303", "#ff4d2e", "#ffc23b"),
    "espacio": ("#140b3a", "#04020f", "#b388ff", "#5ce1e6"),
    "selva": ("#0b3a1f", "#02120a", "#3dff8f", "#f9f871"),
    "sangre": ("#2a0610", "#0b0105", "#ff2e55", "#ffb3c1"),
    "oro": ("#2b2108", "#0d0a02", "#ffd23f", "#fff3b0"),
    "toxico": ("#1f2a06", "#080c01", "#c6ff3d", "#ffe14d"),
    "oceano": ("#06283a", "#010b12", "#2ee6d6", "#ffd166"),
    "noche": ("#1a1030", "#06030f", "#ff7ad9", "#7afcff"),
    "piedra": ("#2a2a33", "#0b0b10", "#ff9f43", "#feca57"),
    "matrix": ("#06200f", "#010803", "#39ff6a", "#b5ffcb"),
}


def hex2rgb(h):
    return V.hex2rgb(h)


# ================================================================ guion
class Escena:
    def __init__(self, tipo, args, kicker, texto):
        self.tipo, self.args, self.kicker, self.texto = tipo, args, kicker, texto
        self.audio = None        # np.float32 a 44.1k
        self.palabras = []       # (palabra, ini, fin) relativos a la escena
        self.dur = 0.0
        self.ini = 0.0


def leer_guion(ruta):
    meta = {"titulo": os.path.basename(ruta), "paleta": "noche", "musica": "misterio", "corto": ""}
    escenas = []
    actual = None
    with open(ruta, encoding="utf-8") as f:
        for linea in f:
            s = linea.strip()
            if not s or s.startswith("#"):
                continue
            m = re.match(r"^(titulo|paleta|musica|corto)\s*:\s*(.+)$", s, re.I)
            if m and not escenas and actual is None:
                meta[m.group(1).lower()] = m.group(2).strip()
                continue
            if s.startswith("["):
                kicker = ""
                if ">>" in s:
                    s, kicker = s.split(">>", 1)
                    kicker = kicker.strip()
                    s = s.strip()
                partes = [p.strip() for p in s.strip("[] ").split("|")]
                actual = Escena(partes[0].lower(), partes[1:], kicker, "")
                escenas.append(actual)
            elif actual is not None:
                actual.texto = (actual.texto + " " + s).strip()
    escenas = [e for e in escenas if e.texto.strip()]
    return meta, escenas


# ================================================================ voz
_voz = None


def cargar_voz():
    global _voz
    if _voz is None:
        import warnings
        warnings.filterwarnings("ignore")
        from piper_tts import PiperVoice
        _voz = PiperVoice.load(VOZ)
    return _voz


def frases(texto):
    partes = re.split(r"(?<=[\.\!\?…:;])\s+", texto.strip())
    return [p for p in partes if p.strip()]


def peso_palabra(p):
    base = len(re.findall(r"[aeiouáéíóúü]+", p.lower()))
    dig = len(re.findall(r"\d", p))
    w = max(1, base) + dig * 1.6 + 0.4
    if re.search(r"[,;:]$", p):
        w += 1.0
    return w


def sintetizar(texto, length_scale):
    from piper_tts import SynthesisConfig
    voz = cargar_voz()
    cfg = SynthesisConfig(length_scale=length_scale, noise_scale=0.6, noise_w_scale=0.8)
    trozos, palabras, t = [], [], 0.0
    pausa = np.zeros(int(0.30 * SR), np.float32)
    for fr in frases(texto):
        audios = [c.audio_float_array for c in voz.synthesize(fr, cfg)]
        if not audios:
            continue
        a16 = np.concatenate(audios).astype(np.float32)
        sr_in = voz.config.sample_rate
        n_out = int(len(a16) * SR / sr_in)
        a = np.interp(np.linspace(0, len(a16) - 1, n_out), np.arange(len(a16)), a16).astype(np.float32)
        # recortar silencios de los bordes
        env = np.abs(a) > 0.01
        if env.any():
            i0 = max(0, np.argmax(env) - int(0.03 * SR))
            i1 = min(len(a), len(a) - np.argmax(env[::-1]) + int(0.06 * SR))
            a = a[i0:i1]
        dur = len(a) / SR
        ws = fr.split()
        pesos = [peso_palabra(w) for w in ws]
        tot = sum(pesos)
        acc = 0.0
        for w, p in zip(ws, pesos):
            ini = t + dur * acc / tot
            acc += p
            fin = t + dur * acc / tot
            palabras.append((w, ini, fin))
        trozos += [a, pausa]
        t += dur + len(pausa) / SR
    if not trozos:
        return np.zeros(int(SR * 0.5), np.float32), []
    return np.concatenate(trozos[:-1]), palabras


def preparar_audio_voz(escenas, length_scale, prueba=False):
    pre_primera, pre, post = 0.9, 0.45, 0.65
    t = 0.0
    for i, e in enumerate(escenas):
        e.audio, pal = sintetizar(e.texto, length_scale) if e.texto else (np.zeros(int(SR * 2.5), np.float32), [])
        p0 = pre_primera if i == 0 else pre
        extra = 0.0
        if e.tipo in ("titulo",):
            extra = 0.8
        if e.tipo == "final":
            extra = 2.5
        dur = p0 + len(e.audio) / SR + post + extra
        dur = max(dur, 3.0)
        nfr = int(round(dur * FPS))
        e.dur = nfr / FPS
        e.ini = t
        e.desfase = p0
        e.palabras = [(w, a + p0, b + p0) for (w, a, b) in pal]
        t += e.dur
    return t


# ================================================================ música
NOTAS = {"C": 0, "C#": 1, "D": 2, "D#": 3, "E": 4, "F": 5, "F#": 6, "G": 7, "G#": 8, "A": 9, "A#": 10, "B": 11}
PROGRESIONES = {
    "misterio": [("A", "m"), ("F", ""), ("D", "m"), ("E", "")],
    "epico": [("D", "m"), ("A#", ""), ("F", ""), ("C", "")],
    "calma": [("C", ""), ("A", "m"), ("F", ""), ("G", "")],
    "tension": [("E", "m"), ("C", ""), ("A", "m"), ("B", "")],
    "aventura": [("G", ""), ("D", ""), ("E", "m"), ("C", "")],
    "espacio": [("F#", "m"), ("D", ""), ("A", ""), ("E", "")],
}


def freq(semitono_desde_a4):
    return 440.0 * 2 ** (semitono_desde_a4 / 12)


def acorde(raiz, tipo, octava=3):
    base = NOTAS[raiz] + 12 * (octava - 4) - 9  # semitonos desde A4
    tercera = 3 if tipo == "m" else 4
    return [base, base + tercera, base + 7, base + 12]


def generar_musica(estilo, duracion, semilla=0):
    prog = PROGRESIONES.get(estilo, PROGRESIONES["misterio"])
    rng = np.random.default_rng(semilla)
    seg = 8.0
    bpm = 84 if estilo not in ("calma",) else 72
    beat = 60.0 / bpm
    n_seg = int(seg * SR)
    loop = []
    for vuelta in range(2):
        for (raiz, tipo) in prog:
            t = np.arange(n_seg) / SR
            notas = acorde(raiz, tipo)
            pad = np.zeros(n_seg, np.float32)
            for nidx, st in enumerate(notas):
                f = freq(st)
                for det in (-0.12, 0.12):
                    ff = f * 2 ** (det / 12)
                    for h, amp in ((1, 1.0), (2, 0.35), (3, 0.15)):
                        pad += (amp * np.sin(2 * np.pi * ff * h * t + rng.uniform(0, 6))).astype(np.float32)
            pad /= 12.0
            env = np.minimum(1, np.minimum(t / 1.2, (seg - t) / 1.2)).astype(np.float32)
            env = np.clip(env, 0, 1) * (0.8 + 0.2 * np.sin(2 * np.pi * t / seg))
            pad *= env
            # arpegio
            arp = np.zeros(n_seg, np.float32)
            patron = [0, 1, 2, 3, 2, 1] if vuelta == 0 else [0, 2, 3, 1, 3, 2]
            paso = beat / 2
            k = 0
            pos = 0.0
            while pos < seg - 0.05:
                st = notas[patron[k % len(patron)]] + 12
                f = freq(st)
                i0 = int(pos * SR)
                larg = int(min(1.2, seg - pos) * SR)
                tt = np.arange(larg) / SR
                nota = (np.sin(2 * np.pi * f * tt) + 0.3 * np.sin(4 * np.pi * f * tt)) * np.exp(-tt * 4.0)
                arp[i0:i0 + larg] += nota[: max(0, min(larg, n_seg - i0))].astype(np.float32)
                pos += paso
                k += 1
            # bajo pulsante
            bajo = np.zeros(n_seg, np.float32)
            fb = freq(notas[0] - 12)
            pos = 0.0
            while pos < seg - 0.05:
                i0 = int(pos * SR)
                larg = int(min(beat, seg - pos) * SR)
                tt = np.arange(larg) / SR
                bajo[i0:i0 + larg] += (np.sin(2 * np.pi * fb * tt) * np.exp(-tt * 3.0)).astype(np.float32)
                pos += beat
            loop.append(0.55 * pad + 0.16 * arp + 0.35 * bajo)
    loop = np.concatenate(loop)
    reps = int(math.ceil(duracion * SR / len(loop))) + 1
    m = np.tile(loop, reps)[: int(duracion * SR)]
    # fade in/out general
    n = len(m)
    fi, fo = int(2 * SR), int(4 * SR)
    m[:fi] *= np.linspace(0, 1, fi)
    m[-fo:] *= np.linspace(1, 0, fo)
    return m / (np.abs(m).max() + 1e-6)


def whoosh(dur=0.6, semilla=0):
    rng = np.random.default_rng(semilla)
    n = int(dur * SR)
    ruido = rng.standard_normal(n).astype(np.float32)
    # filtro paso bajo variable (barrido)
    out = np.zeros(n, np.float32)
    y = 0.0
    alfas = np.linspace(0.02, 0.35, n) ** 1.5
    for i in range(0, n, 64):
        a = alfas[i]
        blk = ruido[i:i + 64]
        for j in range(len(blk)):
            y += a * (blk[j] - y)
            out[i + j] = y
    env = np.sin(np.linspace(0, np.pi, n)) ** 2
    return out * env / (np.abs(out).max() + 1e-6)


def boom(dur=1.6):
    t = np.arange(int(dur * SR)) / SR
    f = 30 + 50 * np.exp(-t * 4)
    fase = 2 * np.pi * np.cumsum(f) / SR
    return (np.sin(fase) * np.exp(-t * 2.5)).astype(np.float32)


_WHOOSH = None


def construir_audio(meta, escenas, total, salida_wav):
    global _WHOOSH
    n = int(math.ceil(total * SR)) + SR
    voz = np.zeros(n, np.float32)
    sfx = np.zeros(n, np.float32)
    for e in escenas:
        i0 = int((e.ini + e.desfase) * SR)
        a = e.audio
        voz[i0:i0 + len(a)] += a[: n - i0]
    pico = np.abs(voz).max() + 1e-6
    voz *= 0.92 / pico
    if _WHOOSH is None:
        _WHOOSH = whoosh()
    for i, e in enumerate(escenas):
        if i == 0:
            b = boom()
            sfx[: len(b)] += b * 0.9
            continue
        i0 = max(0, int((e.ini - 0.3) * SR))
        sfx[i0:i0 + len(_WHOOSH)] += _WHOOSH[: n - i0] * 0.55
        if e.tipo in ("titulo", "numero", "mito"):
            b = boom(1.0)
            j = int((e.ini + 0.3) * SR)
            sfx[j:j + len(b)] += b[: n - j] * 0.5
    musica = generar_musica(meta.get("musica", "misterio"), n / SR + 1, semilla=sum(map(ord, meta["titulo"])) % 1000)
    musica = musica[:n] if len(musica) >= n else np.pad(musica, (0, n - len(musica)))
    # ducking: baja la música cuando hay voz
    vent = int(0.25 * SR)
    env = np.convolve(np.abs(voz[::100]), np.ones(vent // 100) / (vent // 100), mode="same")
    env = np.repeat(env, 100)[:n]
    env = env if len(env) == n else np.pad(env, (0, n - len(env)), mode="edge")
    env = np.clip(env / (env.max() + 1e-6) * 3, 0, 1)
    musica *= (0.30 - 0.17 * env)
    mezcla = voz + musica + sfx * 0.45
    mezcla /= max(1.0, np.abs(mezcla).max() / 0.97)
    # estéreo con un pequeño retardo en la música para dar amplitud
    d = int(0.012 * SR)
    izq = mezcla
    der = voz + np.concatenate([np.zeros(d, np.float32), musica[:-d]]) + sfx * 0.45
    der /= max(1.0, np.abs(der).max() / 0.97)
    st = np.stack([izq, der], axis=1)
    st16 = (np.clip(st, -1, 1) * 32767).astype(np.int16)
    with wave.open(salida_wav, "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(st16.tobytes())


# ================================================================ video
_CACHE = {}


def fondo_base(paleta):
    if paleta in _CACHE:
        return _CACHE[paleta]
    c1, c2 = hex2rgb(PALETAS[paleta][0]), hex2rgb(PALETAS[paleta][1])
    y = np.linspace(0, 1, H)[:, None, None]
    grad = (np.array(c1)[None, None, :] * (1 - y) + np.array(c2)[None, None, :] * y)
    grad = np.repeat(grad, W, axis=1).astype(np.uint8)
    img = Image.fromarray(grad, "RGB")
    # mancha suave (sprite) para luces que se mueven
    s = 900
    yy, xx = np.mgrid[0:s, 0:s]
    d = np.sqrt((xx - s / 2) ** 2 + (yy - s / 2) ** 2) / (s / 2)
    mancha = Image.fromarray((np.clip(1 - d, 0, 1) ** 2 * 110).astype(np.uint8), "L")
    # viñeta
    yy, xx = np.mgrid[0:H:4, 0:W:4]
    d = np.sqrt(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H / 2) / (H * 0.62)) ** 2)
    vin = Image.fromarray((np.clip(d - 0.55, 0, 1) * 330).clip(0, 235).astype(np.uint8), "L").resize((W, H))
    # grano fijo de textura
    rng = np.random.default_rng(1)
    grano = Image.fromarray((rng.random((H // 2, W // 2)) * 22).astype(np.uint8), "L").resize((W, H))
    _CACHE[paleta] = (img, mancha, vin, grano)
    return _CACHE[paleta]


def grupos_subtitulos(palabras):
    grupos, act = [], []
    for p in palabras:
        act.append(p)
        largo = sum(len(x[0]) for x in act) + len(act)
        if len(act) >= 3 or largo > 17 or re.search(r"[\.,;:\?\!…]$", p[0]):
            grupos.append(act)
            act = []
    if act:
        grupos.append(act)
    return grupos


def dibujar_subtitulos(c, t, grupos):
    actual = None
    for gi, g in enumerate(grupos):
        ini = g[0][1]
        fin = grupos[gi + 1][0][1] if gi + 1 < len(grupos) else g[-1][2] + 0.4
        if ini - 0.05 <= t < fin:
            actual = (g, ini)
            break
    if not actual:
        return
    g, ini = actual
    k = V.ease_back(V.prog(t, ini - 0.05, 0.22), 2.5)
    tam = 80 * (0.75 + 0.25 * k)
    ruta = V.F_TEXTO
    textos = [w for (w, _, _) in g]
    espacio = c.ancho(" ", ruta, tam)
    anchos = [c.ancho(w, ruta, tam) for w in textos]
    # partir en dos líneas si no cabe
    lineas = [[]]
    acum = 0
    for i, a in enumerate(anchos):
        if acum + a > 960 and lineas[-1]:
            lineas.append([])
            acum = 0
        lineas[-1].append(i)
        acum += a + espacio
    y0 = 1665 - (len(lineas) - 1) * tam * 0.6
    for li, idxs in enumerate(lineas):
        total = sum(anchos[i] for i in idxs) + espacio * (len(idxs) - 1)
        x = V.CX - total / 2
        y = y0 + li * tam * 1.15
        for i in idxs:
            w, a, b = g[i]
            activa = a - 0.02 <= t < b + 0.05
            col = c.A if activa else c.BLANCO
            yy = y - (8 if activa else 0)
            c.texto(w, x, yy, ruta, tam, col, ancla="lm", borde=10, color_borde=(0, 0, 0))
            x += anchos[i] + espacio


def dibujar_frame(meta, e, idx, n_esc, t, total, grupos, tema):
    paleta = meta["paleta"]
    base, mancha, vin, grano = fondo_base(paleta)
    img = base.copy()
    A, B = tema["acento"], tema["acento2"]
    tg = e.ini + t
    # luces que se mueven
    for j, col in enumerate((A, B)):
        x = int(V.CX + math.sin(tg * 0.21 + j * 2.1) * 380 - 450)
        y = int(700 + j * 650 + math.cos(tg * 0.17 + j) * 300 - 450)
        capa = Image.new("RGB", mancha.size, col)
        img.paste(capa, (x, y), mancha)
    c = V.Canvas(img, tema, seed=idx * 101 + 7)
    V.particulas_flotando(c, tg, 34, c.BLANCO, 26, (2, 5), 110, semilla=idx)
    fn = V.VISUALES.get(e.tipo, V.v_icono)
    fn(c, t, e.dur, e.args)
    if e.kicker:
        V.kicker_titulo(c, t, e.kicker, 300)
    dibujar_subtitulos(c, t, grupos)
    # cabecera: barra de progreso + título corto
    c.d.rectangle((0, 0, W, 12), fill=(0, 0, 0, 120))
    c.d.rectangle((0, 0, int(W * tg / total), 12), fill=A)
    corto = meta.get("corto") or meta["titulo"]
    c.texto(corto.upper(), 60, 80, V.F_BEBAS, 46, c.BLANCO, ancla="lm", alpha=200)
    c.texto(f"{idx + 1:02d}/{n_esc:02d}", W - 60, 80, V.F_BEBAS, 46, A, ancla="rm", alpha=220)
    # transición de entrada
    if idx > 0 and t < 0.5:
        f = V.ease_in_out(t / 0.5)
        off = f * (W + 900)
        c.d.polygon([(-300 + off, 0), (300 + off, 0), (-200 + off, H), (-800 + off, H)], fill=A + (255,))
        c.d.polygon([(-650 + off, 0), (-350 + off, 0), (-850 + off, H), (-1150 + off, H)], fill=B + (200,))
        c.d.rectangle((0, 0, W, H), fill=(255, 255, 255, int(120 * (1 - f))))
    # fundido final del video
    if idx == n_esc - 1 and t > e.dur - 1.0:
        c.d.rectangle((0, 0, W, H), fill=(0, 0, 0, int(255 * V.clamp((t - (e.dur - 1.0)) / 1.0))))
    img.paste((0, 0, 0), (0, 0), vin)
    return img


def render_segmento(trabajo):
    meta, e, idx, n_esc, total, ruta = trabajo
    tema = {
        "acento": hex2rgb(PALETAS[meta["paleta"]][2]),
        "acento2": hex2rgb(PALETAS[meta["paleta"]][3]),
        "fondo2": hex2rgb(PALETAS[meta["paleta"]][1]),
    }
    grupos = grupos_subtitulos(e.palabras)
    nfr = int(round(e.dur * FPS))
    cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}",
           "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-threads", "2",
           "-pix_fmt", "yuv420p", "-g", "60", ruta]
    p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    for f in range(nfr):
        img = dibujar_frame(meta, e, idx, n_esc, f / FPS, total, grupos, tema)
        p.stdin.write(img.tobytes())
    p.stdin.close()
    p.wait()
    return ruta


def render_guion(ruta_guion, salida_dir, prueba=False, workers=4):
    t0 = time.time()
    meta, escenas = leer_guion(ruta_guion)
    if prueba:
        escenas = escenas[:3]
    nombre = os.path.splitext(os.path.basename(ruta_guion))[0]
    ls = 1.0
    total = preparar_audio_voz(escenas, ls)
    if not prueba:
        intentos = 0
        while total < DURACION_MINIMA and intentos < 4:
            ls *= min(1.25, DURACION_MINIMA / total + 0.02)
            ls = min(ls, 1.45)
            total = preparar_audio_voz(escenas, ls)
            intentos += 1
    print(f"[{nombre}] {len(escenas)} escenas, {total:.1f}s (length_scale={ls:.2f}), voz en {time.time() - t0:.0f}s",
          flush=True)
    tmp = tempfile.mkdtemp(prefix=nombre + "_", dir=os.environ.get("TMP_RENDER"))
    wav = os.path.join(tmp, "audio.wav")
    construir_audio(meta, escenas, total, wav)
    for e in escenas:
        e.audio = None  # no mandar audio a los procesos
    trabajos = [(meta, e, i, len(escenas), total, os.path.join(tmp, f"seg{i:03d}.mp4")) for i, e in enumerate(escenas)]
    # primero las escenas largas para repartir mejor
    orden = sorted(trabajos, key=lambda tr: -tr[1].dur)
    with ProcessPoolExecutor(max_workers=workers) as ex:
        list(ex.map(render_segmento, orden))
    lista = os.path.join(tmp, "lista.txt")
    with open(lista, "w") as f:
        for tr in trabajos:
            f.write(f"file '{tr[5]}'\n")
    os.makedirs(salida_dir, exist_ok=True)
    final = os.path.join(salida_dir, nombre + ("-prueba" if prueba else "") + ".mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lista, "-i", wav,
                    "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", final],
                   check=True)
    subprocess.run(["rm", "-rf", tmp])
    print(f"[{nombre}] listo: {final} ({time.time() - t0:.0f}s)", flush=True)
    return final


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("guiones", nargs="+")
    ap.add_argument("--salida", default=os.path.join(AQUI, "..", "videos"))
    ap.add_argument("--prueba", action="store_true")
    ap.add_argument("--workers", type=int, default=os.cpu_count() or 4)
    a = ap.parse_args()
    for g in a.guiones:
        render_guion(g, a.salida, a.prueba, a.workers)


if __name__ == "__main__":
    main()
