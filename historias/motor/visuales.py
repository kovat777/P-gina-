"""Escenas animadas dibujadas 100% con código (Pillow).

Cada visual es una función  v_<tipo>(c, t, dur, args)  donde:
  c    = Canvas (imagen + utilidades de dibujo + tema de colores)
  t    = segundos desde el inicio de la escena
  dur  = duración total de la escena
  args = lista de textos que vienen del guion
"""
import math
import random
from functools import lru_cache

from PIL import Image, ImageDraw, ImageFont

from mapa import puntos_tierra

W, H = 1080, 1920
CX, CY = W // 2, 900

import os
_AQUI = os.path.dirname(os.path.abspath(__file__))
F_TITULO = os.path.join(_AQUI, "..", "fuentes", "Anton-Regular.ttf")
F_BEBAS = os.path.join(_AQUI, "..", "fuentes", "BebasNeue-Regular.ttf")
F_TEXTO = "/usr/share/fonts/opentype/inter/Inter-Black.otf"
F_MEDIO = "/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf"
for _f in (F_TEXTO, F_MEDIO):
    if not os.path.exists(_f):
        raise SystemExit("Falta la fuente " + _f)


@lru_cache(maxsize=512)
def fuente(ruta, tam):
    return ImageFont.truetype(ruta, max(6, int(tam)))


# ---------------------------------------------------------------- easing
def clamp(x, a=0.0, b=1.0):
    return a if x < a else b if x > b else x


def ease_out(x):
    x = clamp(x)
    return 1 - (1 - x) ** 3


def ease_in_out(x):
    x = clamp(x)
    return 3 * x * x - 2 * x * x * x


def ease_back(x, s=1.70158):
    x = clamp(x)
    x -= 1
    return x * x * ((s + 1) * x + s) + 1


def ease_elastic(x):
    x = clamp(x)
    if x in (0, 1):
        return x
    return 2 ** (-10 * x) * math.sin((x * 10 - 0.75) * (2 * math.pi) / 3) + 1


def prog(t, ini, larg):
    return clamp((t - ini) / larg) if larg > 0 else 1.0


def hex2rgb(h):
    h = h.lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mezcla(a, b, k):
    return tuple(int(a[i] + (b[i] - a[i]) * k) for i in range(3))


def rgba(col, alpha):
    return (col[0], col[1], col[2], int(clamp(alpha / 255.0) * 255))


# ---------------------------------------------------------------- canvas
class Canvas:
    def __init__(self, img, tema, seed):
        self.img = img
        self.d = ImageDraw.Draw(img, "RGBA")
        self.tema = tema
        self.rng = random.Random(seed)
        self.seed = seed

    # colores del tema
    @property
    def A(self):
        return self.tema["acento"]

    @property
    def B(self):
        return self.tema["acento2"]

    @property
    def BLANCO(self):
        return (250, 248, 240)

    @property
    def OSC(self):
        return self.tema["fondo2"]

    def texto(self, s, x, y, ruta, tam, color, ancla="mm", borde=0, color_borde=(0, 0, 0), alpha=255):
        f = fuente(ruta, tam)
        col = rgba(color, alpha)
        if borde:
            self.d.text((x, y), s, font=f, fill=col, anchor=ancla, stroke_width=int(borde),
                        stroke_fill=rgba(color_borde, alpha))
        else:
            self.d.text((x, y), s, font=f, fill=col, anchor=ancla)

    def ancho(self, s, ruta, tam):
        return fuente(ruta, tam).getlength(s)

    def envolver(self, s, ruta, tam, ancho_max):
        palabras = s.split()
        lineas, act = [], ""
        for p in palabras:
            prueba = (act + " " + p).strip()
            if self.ancho(prueba, ruta, tam) <= ancho_max or not act:
                act = prueba
            else:
                lineas.append(act)
                act = p
        if act:
            lineas.append(act)
        return lineas

    def ajustar(self, s, ruta, tam, ancho_max, max_lineas):
        """Reduce el tamaño hasta que el texto quepa en max_lineas."""
        while tam > 24:
            ls = self.envolver(s, ruta, tam, ancho_max)
            if len(ls) <= max_lineas and all(self.ancho(l, ruta, tam) <= ancho_max for l in ls):
                return ls, tam
            tam -= 4
        return self.envolver(s, ruta, tam, ancho_max), tam

    def circulo(self, x, y, r, fill=None, outline=None, width=1):
        self.d.ellipse((x - r, y - r, x + r, y + r), fill=fill, outline=outline, width=int(width))

    def brillo(self, x, y, r, col, fuerza=90, pasos=6):
        for i in range(pasos, 0, -1):
            rr = r * i / pasos
            self.circulo(x, y, rr, fill=rgba(col, fuerza / pasos))

    def chip(self, s, x, y, tam=46, fondo=(250, 248, 240), color=(15, 15, 20), alpha=255, ruta=None):
        ruta = ruta or F_TEXTO
        w = self.ancho(s, ruta, tam)
        pad = tam * 0.55
        self.d.rounded_rectangle((x - w / 2 - pad, y - tam * 0.85, x + w / 2 + pad, y + tam * 0.85),
                                 radius=int(tam * 0.4), fill=rgba(fondo, alpha))
        self.texto(s, x, y, ruta, tam, color, alpha=alpha)


# ---------------------------------------------------------------- helpers de figuras
def transformar(pts, x, y, esc, rot=0.0):
    c, s = math.cos(rot), math.sin(rot)
    return [(x + (px * c - py * s) * esc, y + (px * s + py * c) * esc) for px, py in pts]


def estrella_pts(n, r1, r2, rot=0):
    pts = []
    for i in range(n * 2):
        r = r1 if i % 2 == 0 else r2
        a = rot + math.pi * i / n - math.pi / 2
        pts.append((math.cos(a) * r, math.sin(a) * r))
    return pts


def circ_pts(r, n=24, cx=0, cy=0, a0=0, a1=2 * math.pi):
    return [(cx + math.cos(a0 + (a1 - a0) * i / n) * r, cy + math.sin(a0 + (a1 - a0) * i / n) * r) for i in range(n + 1)]


# ---------------------------------------------------------------- iconos (coordenadas en -1..1)
# Cada icono: lista de primitivas (tipo, datos, color) donde color es 'a','b','w','d'
def _ic(nombre):
    P = []
    if nombre == "barco":
        P += [("poly", [(-0.95, 0.15), (0.95, 0.15), (0.7, 0.5), (-0.75, 0.5)], "d"),
              ("poly", [(-0.95, 0.15), (0.95, 0.15), (0.9, 0.25), (-0.9, 0.25)], "w"),
              ("poly", [(-0.6, 0.15), (0.6, 0.15), (0.6, -0.05), (-0.6, -0.05)], "w")]
        for i, x in enumerate((-0.4, -0.1, 0.2, 0.5)):
            P.append(("poly", [(x - 0.07, -0.05), (x + 0.07, -0.05), (x + 0.07, -0.45), (x - 0.07, -0.45)], "a"))
            P.append(("poly", [(x - 0.07, -0.45), (x + 0.07, -0.45), (x + 0.07, -0.52), (x - 0.07, -0.52)], "d"))
        for i in range(8):
            P.append(("circle", (-0.5 + i * 0.14, 0.05, 0.025), "a"))
    elif nombre == "iceberg":
        P += [("poly", [(-0.5, 0.1), (-0.25, -0.55), (-0.05, -0.3), (0.15, -0.75), (0.45, 0.1)], "w"),
              ("poly", [(-0.8, 0.12), (0.85, 0.12), (0.5, 0.9), (-0.55, 0.85)], "b"),
              ("line", [(-1, 0.1), (1, 0.1)], "a")]
    elif nombre == "piramide":
        P += [("poly", [(-0.95, 0.7), (0, -0.75), (0.95, 0.7)], "a"),
              ("poly", [(0, -0.75), (0.95, 0.7), (0.2, 0.7)], "d"),
              ("circle", (0.6, -0.6, 0.18), "w")]
        for k in range(1, 6):
            y = -0.75 + k * 0.29
            hw = (y + 0.75) / 1.45 * 0.95
            P.append(("line", [(-hw, y), (min(hw, 0.2 + (hw - 0.2)), y)], "d"))
    elif nombre == "calavera":
        P += [("circle", (0, -0.15, 0.7), "w"),
              ("poly", [(-0.4, 0.3), (0.4, 0.3), (0.35, 0.8), (-0.35, 0.8)], "w"),
              ("circle", (-0.28, -0.1, 0.2), "d"), ("circle", (0.28, -0.1, 0.2), "d"),
              ("poly", [(0, 0.15), (0.1, 0.35), (-0.1, 0.35)], "d")]
        for x in (-0.2, 0, 0.2):
            P.append(("line", [(x, 0.5), (x, 0.8)], "d"))
    elif nombre == "corona":
        P += [("poly", [(-0.8, 0.45), (-0.9, -0.4), (-0.45, 0.0), (0, -0.6), (0.45, 0.0), (0.9, -0.4), (0.8, 0.45)], "a"),
              ("poly", [(-0.8, 0.45), (0.8, 0.45), (0.8, 0.65), (-0.8, 0.65)], "b")]
        for x, y in ((-0.9, -0.4), (0, -0.6), (0.9, -0.4)):
            P.append(("circle", (x, y - 0.08, 0.1), "w"))
        for x in (-0.45, 0, 0.45):
            P.append(("circle", (x, 0.25, 0.09), "w"))
    elif nombre == "cohete":
        P += [("poly", [(0, -0.95), (0.3, -0.45), (0.3, 0.45), (-0.3, 0.45), (-0.3, -0.45)], "w"),
              ("poly", [(0, -0.95), (0.3, -0.45), (-0.3, -0.45)], "a"),
              ("poly", [(-0.3, 0.1), (-0.6, 0.6), (-0.3, 0.45)], "a"),
              ("poly", [(0.3, 0.1), (0.6, 0.6), (0.3, 0.45)], "a"),
              ("circle", (0, -0.15, 0.14), "b"),
              ("poly", [(-0.2, 0.45), (0.2, 0.45), (0, 0.95)], "b")]
    elif nombre == "ojo":
        P += [("poly", circ_pts(1.0, 20, 0, 0.75, -math.pi * 0.8, -math.pi * 0.2) + circ_pts(1.0, 20, 0, -0.75, math.pi * 0.2, math.pi * 0.8), "w"),
              ("circle", (0, 0, 0.32), "a"), ("circle", (0, 0, 0.15), "d"), ("circle", (0.1, -0.1, 0.06), "w")]
    elif nombre == "llama":
        P += [("poly", [(0, -0.95), (0.35, -0.4), (0.6, 0.1), (0.5, 0.6), (0, 0.85), (-0.5, 0.6), (-0.6, 0.1), (-0.3, -0.3), (-0.2, 0.0)], "a"),
              ("poly", [(0, -0.3), (0.3, 0.2), (0.25, 0.55), (0, 0.7), (-0.25, 0.55), (-0.3, 0.25)], "b"),
              ("poly", [(0, 0.15), (0.13, 0.45), (0, 0.6), (-0.13, 0.45)], "w")]
    elif nombre == "rayo":
        P += [("poly", [(0.15, -0.95), (-0.5, 0.1), (-0.05, 0.1), (-0.2, 0.95), (0.5, -0.15), (0.05, -0.15), (0.3, -0.95)], "a")]
    elif nombre == "castillo":
        P += [("poly", [(-0.8, 0.8), (-0.8, -0.2), (0.8, -0.2), (0.8, 0.8)], "w"),
              ("poly", [(-0.95, 0.8), (-0.95, -0.6), (-0.55, -0.6), (-0.55, 0.8)], "w"),
              ("poly", [(0.55, 0.8), (0.55, -0.6), (0.95, -0.6), (0.95, 0.8)], "w"),
              ("poly", [(-0.25, 0.8), (-0.25, 0.3), (0, 0.15), (0.25, 0.3), (0.25, 0.8)], "d"),
              ("poly", [(-1.0, -0.6), (-0.75, -0.95), (-0.5, -0.6)], "a"),
              ("poly", [(0.5, -0.6), (0.75, -0.95), (1.0, -0.6)], "a")]
        for x in (-0.6, -0.3, 0.0, 0.3):
            P.append(("poly", [(x, -0.2), (x + 0.15, -0.2), (x + 0.15, -0.35), (x, -0.35)], "w"))
    elif nombre == "espada":
        P += [("poly", [(-0.08, 0.35), (-0.08, -0.75), (0, -0.95), (0.08, -0.75), (0.08, 0.35)], "w"),
              ("poly", [(-0.45, 0.35), (0.45, 0.35), (0.45, 0.47), (-0.45, 0.47)], "a"),
              ("poly", [(-0.07, 0.47), (0.07, 0.47), (0.07, 0.85), (-0.07, 0.85)], "b"),
              ("circle", (0, 0.9, 0.1), "a")]
    elif nombre == "pergamino":
        P += [("poly", [(-0.65, -0.8), (0.65, -0.8), (0.65, 0.8), (-0.65, 0.8)], "w"),
              ("circle", (-0.65, -0.8, 0.13), "a"), ("circle", (0.65, -0.8, 0.13), "a"),
              ("circle", (-0.65, 0.8, 0.13), "a"), ("circle", (0.65, 0.8, 0.13), "a")]
        for k in range(6):
            y = -0.55 + k * 0.2
            P.append(("line", [(-0.45, y), (0.45 - (k % 2) * 0.2, y)], "d"))
    elif nombre == "libro":
        P += [("poly", [(0, -0.6), (-0.9, -0.75), (-0.9, 0.65), (0, 0.8)], "w"),
              ("poly", [(0, -0.6), (0.9, -0.75), (0.9, 0.65), (0, 0.8)], "w"),
              ("line", [(0, -0.6), (0, 0.8)], "a")]
        for k in range(5):
            y = -0.4 + k * 0.22
            P.append(("line", [(-0.75, y - 0.05), (-0.15, y + 0.03)], "d"))
            P.append(("line", [(0.15, y + 0.03), (0.75, y - 0.05)], "d"))
    elif nombre == "bombilla":
        P += [("circle", (0, -0.25, 0.6), "a"),
              ("poly", [(-0.3, 0.2), (0.3, 0.2), (0.25, 0.6), (-0.25, 0.6)], "a"),
              ("poly", [(-0.25, 0.6), (0.25, 0.6), (0.25, 0.85), (-0.25, 0.85)], "w"),
              ("line", [(-0.15, -0.2), (0, 0.05), (0.15, -0.2)], "w")]
    elif nombre == "moneda":
        P += [("circle", (0, 0, 0.9), "a"), ("circle", (0, 0, 0.72), "b"), ("circle", (0, 0, 0.62), "a"),
              ("poly", estrella_pts(5, 0.45, 0.2), "w")]
    elif nombre == "volcan":
        P += [("poly", [(-1, 0.85), (-0.25, -0.45), (0.25, -0.45), (1, 0.85)], "d"),
              ("poly", [(-0.25, -0.45), (0.25, -0.45), (0.15, -0.1), (0.05, 0.2), (-0.1, -0.05), (-0.2, -0.3)], "a"),
              ("circle", (-0.15, -0.75, 0.2), "w"), ("circle", (0.12, -0.85, 0.24), "w"), ("circle", (0.35, -0.7, 0.17), "w")]
    elif nombre == "avion":
        P += [("poly", [(-0.95, 0.05), (0.8, -0.08), (0.98, 0), (0.8, 0.08), (-0.95, 0.12)], "w"),
              ("poly", [(0.1, 0.0), (-0.3, -0.8), (-0.45, -0.8), (-0.25, 0.0)], "a"),
              ("poly", [(0.1, 0.1), (-0.3, 0.85), (-0.45, 0.85), (-0.25, 0.1)], "a"),
              ("poly", [(-0.75, 0.05), (-0.95, -0.35), (-0.85, -0.35), (-0.6, 0.05)], "a")]
    elif nombre == "montana":
        P += [("poly", [(-1, 0.8), (-0.3, -0.6), (0.1, 0.1), (0.4, -0.3), (1, 0.8)], "d"),
              ("poly", [(-0.3, -0.6), (-0.1, -0.2), (-0.2, -0.1), (-0.35, -0.25), (-0.47, -0.25)], "w"),
              ("poly", [(0.4, -0.3), (0.55, -0.05), (0.33, -0.15)], "w")]
    elif nombre == "luna":
        P += [("circle", (0, 0, 0.85), "w"), ("circle", (0.3, -0.2, 0.15), "d"), ("circle", (-0.35, 0.25, 0.2), "d"),
              ("circle", (0.1, 0.45, 0.1), "d"), ("circle", (-0.25, -0.4, 0.09), "d")]
    elif nombre == "sol":
        P += [("poly", estrella_pts(12, 0.95, 0.6), "a"), ("circle", (0, 0, 0.55), "b")]
    elif nombre == "ancla":
        P += [("line", [(0, -0.7), (0, 0.8)], "w"), ("line", [(-0.4, -0.35), (0.4, -0.35)], "w"),
              ("line", circ_pts(0.75, 16, 0, 0.05, 0.3, math.pi - 0.3), "w"),
              ("circle", (0, -0.82, 0.14), "a")]
    elif nombre == "llave":
        P += [("circle", (-0.5, 0, 0.38), "a"), ("circle", (-0.5, 0, 0.17), "d"),
              ("poly", [(-0.15, -0.08), (0.95, -0.08), (0.95, 0.08), (-0.15, 0.08)], "a"),
              ("poly", [(0.6, 0.08), (0.72, 0.08), (0.72, 0.35), (0.6, 0.35)], "a"),
              ("poly", [(0.8, 0.08), (0.92, 0.08), (0.92, 0.28), (0.8, 0.28)], "a")]
    elif nombre == "atomo":
        P += [("circle", (0, 0, 0.18), "a")]
        for k in range(3):
            a = k * math.pi / 3
            pts = [(math.cos(u) * 0.95, math.sin(u) * 0.35) for u in [2 * math.pi * i / 40 for i in range(41)]]
            P.append(("line", transformar(pts, 0, 0, 1, a), "w"))
    elif nombre == "planeta":
        P += [("circle", (0, 0, 0.6), "a"), ("circle", (0.15, -0.15, 0.45), "b"),
              ("line", [(math.cos(u) * 1.0, math.sin(u) * 0.25 - math.cos(u) * 0.2) for u in [2 * math.pi * i / 40 for i in range(41)]], "w")]
    elif nombre == "columna":
        P += [("poly", [(-1, -0.55), (0, -0.95), (1, -0.55)], "w"),
              ("poly", [(-0.95, -0.55), (0.95, -0.55), (0.95, -0.42), (-0.95, -0.42)], "a"),
              ("poly", [(-1, 0.75), (1, 0.75), (1, 0.9), (-1, 0.9)], "w")]
        for x in (-0.75, -0.25, 0.25, 0.75):
            P.append(("poly", [(x - 0.12, -0.42), (x + 0.12, -0.42), (x + 0.12, 0.75), (x - 0.12, 0.75)], "w"))
    elif nombre == "cuadro":
        P += [("poly", [(-0.8, -0.95), (0.8, -0.95), (0.8, 0.95), (-0.8, 0.95)], "a"),
              ("poly", [(-0.65, -0.8), (0.65, -0.8), (0.65, 0.8), (-0.65, 0.8)], "d"),
              ("circle", (0, -0.15, 0.3), "b"),
              ("poly", [(-0.45, 0.8), (-0.35, 0.25), (0, 0.12), (0.35, 0.25), (0.45, 0.8)], "b"),
              ("circle", (0, -0.15, 0.22), "w")]
    elif nombre == "virus":
        for k in range(10):
            a = 2 * math.pi * k / 10
            P.append(("line", [(math.cos(a) * 0.5, math.sin(a) * 0.5), (math.cos(a) * 0.85, math.sin(a) * 0.85)], "w"))
            P.append(("circle", (math.cos(a) * 0.88, math.sin(a) * 0.88, 0.09), "a"))
        P += [("circle", (0, 0, 0.55), "a"), ("circle", (-0.15, -0.1, 0.12), "b"), ("circle", (0.2, 0.15, 0.09), "b")]
    elif nombre == "rata":
        P += [("poly", circ_pts(0.55, 20, 0, 0.1, math.pi, 2 * math.pi) + [(0.55, 0.3), (-0.55, 0.3)], "w"),
              ("poly", [(0.4, -0.2), (0.95, 0.15), (0.45, 0.3)], "w"),
              ("circle", (0.45, -0.25, 0.15), "w"), ("circle", (0.7, 0.05, 0.04), "d"),
              ("line", [(-0.55, 0.25), (-0.8, 0.0), (-0.95, 0.3)], "a")]
    elif nombre == "mascara":
        P += [("poly", circ_pts(0.85, 24, 0, -0.1, math.pi, 2 * math.pi) + [(0.85, -0.1), (0.6, 0.5), (0, 0.85), (-0.6, 0.5), (-0.85, -0.1)], "w"),
              ("poly", [(-0.55, -0.25), (-0.15, -0.25), (-0.2, -0.05), (-0.5, -0.05)], "d"),
              ("poly", [(0.55, -0.25), (0.15, -0.25), (0.2, -0.05), (0.5, -0.05)], "d"),
              ("line", circ_pts(0.35, 12, 0, 0.15, 0.4, math.pi - 0.4), "d")]
    elif nombre == "radio":
        P += [("poly", [(-0.9, -0.3), (0.9, -0.3), (0.9, 0.75), (-0.9, 0.75)], "w"),
              ("circle", (-0.4, 0.22, 0.3), "d"), ("circle", (-0.4, 0.22, 0.12), "a"),
              ("poly", [(0.15, 0.0), (0.7, 0.0), (0.7, 0.15), (0.15, 0.15)], "a"),
              ("line", [(0.5, -0.3), (0.8, -0.95)], "w")]
    elif nombre == "tren":
        P += [("poly", [(-0.9, -0.2), (0.4, -0.2), (0.4, 0.5), (-0.9, 0.5)], "w"),
              ("poly", [(0.4, -0.6), (0.9, -0.6), (0.9, 0.5), (0.4, 0.5)], "a"),
              ("poly", [(-0.7, -0.2), (-0.5, -0.2), (-0.45, -0.65), (-0.75, -0.65)], "d"),
              ("circle", (-0.6, 0.6, 0.2), "d"), ("circle", (0.0, 0.6, 0.2), "d"), ("circle", (0.6, 0.6, 0.2), "d")]
    elif nombre == "casco":
        P += [("poly", circ_pts(0.65, 20, 0, 0.2, math.pi, 2 * math.pi), "w"),
              ("poly", [(-0.7, 0.2), (0.7, 0.2), (0.7, 0.35), (-0.7, 0.35)], "a"),
              ("poly", [(-0.6, -0.1), (-1.0, -0.75), (-0.85, -0.2)], "b"),
              ("poly", [(0.6, -0.1), (1.0, -0.75), (0.85, -0.2)], "b"),
              ("poly", [(-0.07, 0.35), (0.07, 0.35), (0.05, 0.75), (-0.05, 0.75)], "a")]
    elif nombre == "brujula":
        P += [("circle", (0, 0, 0.9), "w"), ("circle", (0, 0, 0.78), "d"),
              ("poly", [(0, -0.7), (0.14, 0), (0, 0.7), (-0.14, 0)], "w"),
              ("poly", [(0, -0.7), (0.14, 0), (-0.14, 0)], "a"), ("circle", (0, 0, 0.07), "b")]
    elif nombre == "reloj_arena":
        P += [("poly", [(-0.6, -0.85), (0.6, -0.85), (0.08, 0), (0.6, 0.85), (-0.6, 0.85), (-0.08, 0)], "w"),
              ("poly", [(-0.35, -0.55), (0.35, -0.55), (0.04, -0.05), (-0.04, -0.05)], "a"),
              ("poly", [(-0.5, 0.82), (0.5, 0.82), (0, 0.45)], "a"),
              ("poly", [(-0.75, -0.95), (0.75, -0.95), (0.75, -0.85), (-0.75, -0.85)], "b"),
              ("poly", [(-0.75, 0.95), (0.75, 0.95), (0.75, 0.85), (-0.75, 0.85)], "b")]
    elif nombre == "dinosaurio":
        P += [("poly", [(-0.95, 0.1), (-0.4, -0.15), (0.1, -0.2), (0.35, -0.55), (0.5, -0.75), (0.9, -0.7), (0.95, -0.55),
                        (0.6, -0.5), (0.5, -0.3), (0.4, 0.05), (0.25, 0.3), (0.3, 0.8), (0.15, 0.8), (0.05, 0.35),
                        (-0.25, 0.35), (-0.3, 0.8), (-0.45, 0.8), (-0.45, 0.25)], "w"),
              ("circle", (0.72, -0.66, 0.04), "d")]
    elif nombre == "asteroide":
        pts = [(math.cos(a) * r, math.sin(a) * r) for a, r in
               zip([2 * math.pi * i / 11 for i in range(11)], [0.6, 0.5, 0.62, 0.55, 0.45, 0.6, 0.52, 0.58, 0.48, 0.6, 0.55])]
        P += [("poly", [(-0.2, -0.3), (-1.0, -0.95), (-0.35, -0.1)], "a"),
              ("poly", [(0.0, -0.4), (-0.8, -1.0), (-0.2, -0.3)], "b"),
              ("poly", pts, "w"), ("circle", (0.15, 0.05, 0.12), "d"), ("circle", (-0.15, 0.2, 0.08), "d")]
    elif nombre == "dna":
        for k in range(14):
            y = -0.9 + k * 0.14
            x = math.sin(k * 0.7) * 0.55
            P.append(("line", [(-x, y), (x, y)], "w"))
            P.append(("circle", (x, y, 0.07), "a"))
            P.append(("circle", (-x, y, 0.07), "b"))
    elif nombre == "ondas":
        P += [("circle", (0, 0, 0.15), "a")]
        for r in (0.4, 0.65, 0.9):
            P.append(("line", circ_pts(r, 24, 0, 0, -0.8, 0.8), "w"))
            P.append(("line", circ_pts(r, 24, 0, 0, math.pi - 0.8, math.pi + 0.8), "w"))
    elif nombre == "corazon":
        pts = []
        for i in range(40):
            u = 2 * math.pi * i / 40
            x = 16 * math.sin(u) ** 3
            y = -(13 * math.cos(u) - 5 * math.cos(2 * u) - 2 * math.cos(3 * u) - math.cos(4 * u))
            pts.append((x / 18, y / 18))
        P += [("poly", pts, "a")]
    else:  # interrogación por defecto
        P += [("circle", (0, 0, 0.9), "a"), ("circle", (0, 0, 0.75), "d")]
    return P


_ICONOS = {}


def icono(c, nombre, x, y, esc, rot=0.0, alpha=255, contorno=True):
    if nombre not in _ICONOS:
        _ICONOS[nombre] = _ic(nombre)
    cols = {"a": c.A, "b": c.B, "w": c.BLANCO, "d": c.OSC}
    ancho_linea = max(3, int(esc * 0.07))
    for tipo, datos, ck in _ICONOS[nombre]:
        col = rgba(cols[ck], alpha)
        if tipo == "poly":
            pts = transformar(datos, x, y, esc, rot)
            if contorno:
                c.d.polygon(pts, fill=col, outline=rgba((10, 10, 14), alpha * 0.6))
            else:
                c.d.polygon(pts, fill=col)
        elif tipo == "circle":
            px, py, r = datos
            (qx, qy), = transformar([(px, py)], x, y, esc, rot)
            c.circulo(qx, qy, r * esc, fill=col)
        elif tipo == "line":
            pts = transformar(datos, x, y, esc, rot)
            c.d.line(pts, fill=col, width=ancho_linea, joint="curve")


# ---------------------------------------------------------------- partículas
def particulas_flotando(c, t, n=40, color=None, vel=30, tam=(2, 6), alpha=120, semilla=0):
    rng = random.Random(semilla + 991)
    color = color or c.BLANCO
    for _ in range(n):
        x0, y0 = rng.uniform(0, W), rng.uniform(0, H)
        v = rng.uniform(0.4, 1.0) * vel
        fase = rng.uniform(0, 6.28)
        r = rng.uniform(*tam)
        y = (y0 - t * v) % (H + 40) - 20
        x = x0 + math.sin(t * 0.6 + fase) * 25
        a = alpha * (0.5 + 0.5 * math.sin(t * 1.3 + fase))
        c.circulo(x, y, r, fill=rgba(color, a))


def anillos_pulso(c, x, y, t, r0=150, r1=480, periodo=2.0, n=3, col=None, ancho=4):
    col = col or c.A
    for k in range(n):
        f = ((t / periodo) + k / n) % 1.0
        r = r0 + (r1 - r0) * f
        c.circulo(x, y, r, outline=rgba(col, 200 * (1 - f)), width=ancho)


def kicker_titulo(c, t, s, y=330):
    """Etiqueta grande arriba de la escena (como en los reels)."""
    if not s:
        return
    k = ease_back(prog(t, 0.15, 0.5))
    lineas, tam = c.ajustar(s.upper(), F_TITULO, 92, 940, 2)
    for i, l in enumerate(lineas):
        yy = y + i * tam * 1.12 - (1 - k) * 60
        c.texto(l, CX, yy, F_TITULO, tam, c.BLANCO, borde=7, color_borde=(0, 0, 0), alpha=255 * clamp(k * 1.4))


# ================================================================= VISUALES
def v_titulo(c, t, dur, args):
    titulo = args[0] if args else ""
    sub = args[1] if len(args) > 1 else ""
    # rayos giratorios
    n = 18
    for i in range(n):
        a = t * 0.15 + 2 * math.pi * i / n
        a2 = a + math.pi / n * 0.6
        pts = [(CX, CY), (CX + math.cos(a) * 1800, CY + math.sin(a) * 1800), (CX + math.cos(a2) * 1800, CY + math.sin(a2) * 1800)]
        c.d.polygon(pts, fill=rgba(c.A, 26))
    anillos_pulso(c, CX, CY, t, 200, 700, 3.0, 3, c.A, 5)
    lineas, tam = c.ajustar(titulo.upper(), F_TITULO, 190, 960, 3)
    alto = len(lineas) * tam * 1.05
    y0 = CY - alto / 2 + tam * 0.5 - 40
    idx = 0
    for i, l in enumerate(lineas):
        k = ease_back(prog(t, 0.2 + 0.18 * i, 0.55), 2.2)
        s = tam * (0.3 + 0.7 * k)
        col = c.A if i == len(lineas) - 1 and len(lineas) > 1 else c.BLANCO
        c.texto(l, CX, y0 + i * tam * 1.05, F_TITULO, s, col, borde=9, alpha=255 * clamp(k * 2))
        idx += 1
    if sub:
        k = ease_out(prog(t, 0.9, 0.6))
        yy = y0 + len(lineas) * tam * 1.05 + 30
        lsub, ts = c.ajustar(sub, F_TEXTO, 50, 900, 2)
        for j, l in enumerate(lsub):
            c.chip(l, CX, yy + j * ts * 1.9 + (1 - k) * 40, ts, alpha=255 * k)


def _num_parse(s):
    limpio = s.replace(".", "").replace(",", "").replace(" ", "")
    pre, dig, suf = "", "", ""
    for ch in limpio:
        if ch.isdigit() and not suf:
            dig += ch
        elif not dig:
            pre += ch
        else:
            suf += ch
    return pre, int(dig) if dig else 0, suf


def _fmt_num(n, sep="."):
    s = f"{n:,}".replace(",", sep)
    return s


def v_numero(c, t, dur, args):
    valor = args[0] if args else "0"
    etiqueta = args[1] if len(args) > 1 else ""
    pre, n, suf = _num_parse(valor)
    k = ease_out(prog(t, 0.3, 2.2))
    actual = int(round(n * k))
    usa_sep = n >= 10000
    txt = pre + (_fmt_num(actual) if usa_sep else str(actual)) + suf
    # anillo de progreso
    r = 330
    c.circulo(CX, CY, r, outline=rgba(c.BLANCO, 40), width=22)
    a1 = -90 + 360 * k
    c.d.arc((CX - r, CY - r, CX + r, CY + r), -90, a1, fill=rgba(c.A, 255), width=22)
    ex, ey = CX + math.cos(math.radians(a1)) * r, CY + math.sin(math.radians(a1)) * r
    c.brillo(ex, ey, 60, c.A, 160)
    c.circulo(ex, ey, 18, fill=c.BLANCO)
    # número
    tam = 230
    ancho_final = c.ancho(pre + (_fmt_num(n) if usa_sep else str(n)) + suf, F_TITULO, tam)
    if ancho_final > 560:
        tam = int(tam * 560 / ancho_final)
    pulso = 1 + 0.06 * math.sin(max(0, t - 2.5) * 3) * (1 if t > 2.5 else 0)
    c.texto(txt, CX, CY - 10, F_TITULO, tam * pulso, c.BLANCO, borde=8)
    if etiqueta:
        ke = ease_back(prog(t, 1.0, 0.6))
        ls, ts = c.ajustar(etiqueta.upper(), F_TEXTO, 48, 860, 2)
        for i, l in enumerate(ls):
            c.chip(l, CX, CY + 470 + i * ts * 1.9, ts, fondo=c.A, color=(10, 10, 14), alpha=255 * ke)
    # explosión al terminar
    if t > 2.5:
        f = prog(t, 2.5, 1.2)
        rng = random.Random(c.seed)
        for i in range(26):
            a = rng.uniform(0, 6.28)
            d = 340 + f * rng.uniform(80, 260)
            c.circulo(CX + math.cos(a) * d, CY + math.sin(a) * d, 7 * (1 - f) + 1, fill=rgba(c.B, 255 * (1 - f)))


def v_reloj(c, t, dur, args):
    anio = args[0] if args else ""
    etiqueta = args[1] if len(args) > 1 else ""
    r = 300
    cy = CY - 60
    c.circulo(CX, cy, r + 30, fill=rgba(c.OSC, 220), outline=rgba(c.A, 255), width=10)
    for i in range(60):
        a = 2 * math.pi * i / 60
        l = 40 if i % 5 == 0 else 15
        w = 8 if i % 5 == 0 else 3
        c.d.line([(CX + math.cos(a) * (r - l), cy + math.sin(a) * (r - l)), (CX + math.cos(a) * r, cy + math.sin(a) * r)],
                 fill=rgba(c.BLANCO, 220), width=w)
    vel = 1 - ease_out(prog(t, 0, 3.0))
    giro = t * 2 + (1 - vel) * 0  # base
    ang_min = (t * 14 * vel + t * 0.3) - math.pi / 2
    ang_h = ang_min / 12 - math.pi / 3
    c.d.line([(CX, cy), (CX + math.cos(ang_h) * r * 0.5, cy + math.sin(ang_h) * r * 0.5)], fill=c.BLANCO, width=18)
    c.d.line([(CX, cy), (CX + math.cos(ang_min) * r * 0.82, cy + math.sin(ang_min) * r * 0.82)], fill=c.A, width=10)
    c.circulo(CX, cy, 22, fill=c.A)
    if anio:
        pre, n, suf = _num_parse(anio)
        if n:
            k = ease_out(prog(t, 0, 2.6))
            ini = n - 120 if n > 200 else 0
            val = int(ini + (n - ini) * k)
            txt = pre + str(val) + suf
        else:
            txt = anio
        c.texto(txt, CX, cy + r + 170, F_TITULO, 190, c.BLANCO, borde=8)
    if etiqueta:
        ke = ease_back(prog(t, 0.8, 0.6))
        c.chip(etiqueta.upper(), CX, cy + r + 330, 44, fondo=c.A, alpha=255 * ke)


def v_linea(c, t, dur, args):
    items = []
    for a in args:
        if ":" in a:
            y, txt = a.split(":", 1)
            items.append((y.strip(), txt.strip()))
        else:
            items.append((a, ""))
    if not items:
        return
    n = len(items)
    esp = 560
    tramo = max(1.0, (dur - 0.6) / n)
    pos = clamp((t - 0.3) / tramo, 0, n - 1)
    # suaviza entre items
    i0 = int(pos)
    f = ease_in_out((pos - i0) / 1.0 * 2.2 - 0.6) if i0 < n - 1 else 0
    foco = i0 + f
    offx = CX - foco * esp
    ly = CY
    c.d.line([(offx - 400, ly), (offx + (n - 1) * esp + 400, ly)], fill=rgba(c.BLANCO, 90), width=6)
    prog_x = offx + clamp(t / (tramo * n)) * (n - 1) * esp
    c.d.line([(offx - 400, ly), (min(prog_x, offx + foco * esp), ly)], fill=c.A, width=10)
    for i, (anio, txt) in enumerate(items):
        x = offx + i * esp
        if x < -400 or x > W + 400:
            continue
        aparicion = ease_back(prog(t, 0.3 + i * tramo - 0.4, 0.6))
        act = 1 - min(1, abs(foco - i))
        rr = 24 + 16 * act
        c.circulo(x, ly, rr, fill=c.A if aparicion > 0.5 else rgba(c.BLANCO, 120), outline=c.BLANCO, width=5)
        if act > 0.2:
            anillos_pulso(c, x, ly, t, 40, 120, 1.4, 2, c.A, 3)
        tam = 130 + 40 * act
        c.texto(anio, x, ly - 170 - 30 * act, F_TITULO, tam, c.A if act > 0.5 else c.BLANCO, borde=7,
                alpha=255 * clamp(0.35 + aparicion))
        if txt:
            ls, ts = c.ajustar(txt, F_TEXTO, 46, 470, 4)
            for j, l in enumerate(ls):
                c.texto(l, x, ly + 110 + j * ts * 1.25, F_TEXTO, ts, c.BLANCO, borde=5,
                        alpha=255 * clamp(aparicion) * (0.45 + 0.55 * act))


_TIERRA = None


def _tierra():
    global _TIERRA
    if _TIERRA is None:
        _TIERRA = puntos_tierra()
    return _TIERRA


def _proy(lat, lon, lat0, lon0, R, cx, cy):
    la, lo = math.radians(lat), math.radians(lon - lon0)
    la0 = math.radians(lat0)
    x = math.cos(la) * math.sin(lo)
    y = math.cos(la0) * math.sin(la) - math.sin(la0) * math.cos(la) * math.cos(lo)
    z = math.sin(la0) * math.sin(la) + math.cos(la0) * math.cos(la) * math.cos(lo)
    return cx + x * R, cy - y * R, z


def v_globo(c, t, dur, args):
    try:
        lat = float(args[0])
        lon = float(args[1])
    except (IndexError, ValueError):
        lat, lon = 20.0, 0.0
    etiqueta = args[2] if len(args) > 2 else ""
    R = 400
    cy = CY - 20
    k = ease_in_out(prog(t, 0, min(3.5, dur * 0.6)))
    lon0 = lon - 110 * (1 - k) + 6 * math.sin(t * 0.3)
    lat0 = lat * 0.6 * k + 15 * (1 - k)
    # atmósfera
    c.brillo(CX, cy, R * 1.25, c.A, 70, 8)
    c.circulo(CX, cy, R, fill=rgba(c.OSC, 255), outline=rgba(c.A, 255), width=6)
    # retícula
    for mer in range(-180, 180, 20):
        pts = []
        for la in range(-90, 91, 6):
            x, y, z = _proy(la, mer, lat0, lon0, R, CX, cy)
            if z > 0:
                pts.append((x, y))
            elif len(pts) > 1:
                c.d.line(pts, fill=rgba(c.BLANCO, 45), width=2)
                pts = []
            else:
                pts = []
        if len(pts) > 1:
            c.d.line(pts, fill=rgba(c.BLANCO, 45), width=2)
    for par in range(-60, 61, 20):
        pts = []
        for lo in range(-180, 181, 6):
            x, y, z = _proy(par, lo, lat0, lon0, R, CX, cy)
            if z > 0:
                pts.append((x, y))
            elif len(pts) > 1:
                c.d.line(pts, fill=rgba(c.BLANCO, 45), width=2)
                pts = []
            else:
                pts = []
        if len(pts) > 1:
            c.d.line(pts, fill=rgba(c.BLANCO, 45), width=2)
    # tierra
    for la, lo in _tierra():
        x, y, z = _proy(la, lo, lat0, lon0, R, CX, cy)
        if z > 0.02:
            r = 4 + 5 * z
            c.circulo(x, y, r, fill=rgba(c.B, 90 + 150 * z))
    # marcador
    x, y, z = _proy(lat, lon, lat0, lon0, R, CX, cy)
    if z > 0:
        ap = ease_back(prog(t, min(3.0, dur * 0.5), 0.6))
        anillos_pulso(c, x, y, t, 10, 110, 1.6, 3, c.A, 5)
        c.circulo(x, y, 18 * ap, fill=c.A, outline=c.BLANCO, width=5)
        if etiqueta and ap > 0:
            c.d.line([(x, y), (x, y - 120 * ap)], fill=c.BLANCO, width=4)
            c.chip(etiqueta.upper(), x if 220 < x < W - 220 else CX, y - 150 * ap, 44, fondo=c.BLANCO, alpha=255 * clamp(ap))


def v_espacio(c, t, dur, args):
    etiqueta = args[0] if args else ""
    rng = random.Random(c.seed + 5)
    for _ in range(220):
        a = rng.uniform(0, 6.28)
        d0 = rng.uniform(0, 1)
        v = rng.uniform(0.08, 0.22)
        d = ((d0 + t * v) % 1.0)
        dist = 30 + (d ** 2.2) * 1300
        x, y = CX + math.cos(a) * dist, CY + math.sin(a) * dist
        dist2 = 30 + (max(0, d - 0.03) ** 2.2) * 1300
        x2, y2 = CX + math.cos(a) * dist2, CY + math.sin(a) * dist2
        al = 255 * clamp(d * 3)
        c.d.line([(x2, y2), (x, y)], fill=rgba(c.BLANCO, al), width=max(1, int(1 + d * 4)))
    # planeta
    px = CX + 180 + math.sin(t * 0.25) * 40
    py = CY + 120 + math.cos(t * 0.2) * 30
    R = 230
    c.brillo(px, py, R * 1.4, c.A, 60, 6)
    c.circulo(px, py, R, fill=c.A)
    for i in range(6):
        c.circulo(px + 30 + i * 12, py - 30 - i * 10, R * (1 - i * 0.12), fill=rgba(c.B, 40))
    for k in range(4):
        yy = py - R * 0.5 + k * R * 0.3
        hw = math.sqrt(max(0, R * R - (yy - py) ** 2))
        c.d.line([(px - hw, yy), (px + hw, yy)], fill=rgba(c.OSC, 50), width=14)
    c.d.ellipse((px - R * 1.8, py - R * 0.35, px + R * 1.8, py + R * 0.35), outline=rgba(c.BLANCO, 200), width=8)
    # luna orbitando
    a = t * 0.9
    mx, my = px + math.cos(a) * 420, py + math.sin(a) * 120
    c.circulo(mx, my, 40, fill=c.BLANCO)
    if etiqueta:
        k = ease_back(prog(t, 0.4, 0.6))
        c.chip(etiqueta.upper(), CX, CY - 380, 46, alpha=255 * k)


def v_oceano(c, t, dur, args):
    etiqueta = args[0] if args else ""
    extra = (args[1] if len(args) > 1 else "barco").lower()
    # luna
    c.brillo(800, 520, 260, c.BLANCO, 50, 6)
    c.circulo(800, 520, 90, fill=rgba(c.BLANCO, 235))
    hor = 1080
    # reflejo de luna
    for i in range(10):
        yy = hor + 30 + i * 35
        ww = 120 - i * 8 + 20 * math.sin(t * 3 + i)
        c.d.line([(800 - ww, yy), (800 + ww, yy)], fill=rgba(c.BLANCO, 90 - i * 8), width=6)
    # objeto
    bob = math.sin(t * 1.2) * 14
    tilt = math.sin(t * 0.9) * 0.05
    if "iceberg" in extra:
        icono(c, "iceberg", 320, hor - 40 + bob * 0.3, 280, 0)
    if "barco" in extra:
        bx = 420 + (t / max(dur, 1)) * 260
        if "hund" in extra:
            k = ease_in_out(prog(t, dur * 0.25, dur * 0.6))
            tilt = 0.55 * k
            bob += 160 * k
        icono(c, "barco", bx, hor - 60 + bob, 300, tilt)
    # olas
    for capa in range(5):
        yb = hor + capa * 150
        col = mezcla(c.OSC, c.A, 0.15 + capa * 0.08)
        amp = 18 + capa * 8
        pts = [(0, H)]
        for x in range(0, W + 41, 40):
            y = yb + math.sin(x * 0.012 + t * (1.2 + capa * 0.25) + capa) * amp + math.sin(x * 0.03 - t * 2) * amp * 0.3
            pts.append((x, y))
        pts.append((W, H))
        c.d.polygon(pts, fill=rgba(col, 235))
        c.d.line(pts[1:-1], fill=rgba(c.BLANCO, 50), width=3)
    if etiqueta:
        k = ease_back(prog(t, 0.4, 0.6))
        c.chip(etiqueta.upper(), CX, 640, 46, alpha=255 * k)


def v_barras(c, t, dur, args):
    titulo = args[0] if args else ""
    items = []
    for a in args[1:]:
        if ":" in a:
            nom, val = a.rsplit(":", 1)
            try:
                items.append((nom.strip(), float(val.replace(",", "."))))
            except ValueError:
                pass
    if not items:
        return
    mx = max(v for _, v in items) or 1
    n = len(items)
    if titulo:
        kt = ease_back(prog(t, 0.1, 0.5))
        lt, tt = c.ajustar(titulo.upper(), F_TITULO, 80, 940, 2)
        for i, l in enumerate(lt):
            c.texto(l, CX, CY - 540 + i * tt * 1.08 - (1 - kt) * 40, F_TITULO, tt, c.BLANCO, borde=7, alpha=255 * clamp(kt))
    alto_total = 900
    paso = min(200, alto_total / n)
    y0 = CY - (n - 1) * paso / 2
    for i, (nom, val) in enumerate(items):
        k = ease_out(prog(t, 0.4 + i * 0.35, 1.4))
        y = y0 + i * paso
        largo = 820 * (val / mx) * k
        x0 = 130
        c.texto(nom.upper(), x0, y - 52, F_TEXTO, 40, c.BLANCO, ancla="lm", borde=4, alpha=255 * clamp(k * 3))
        c.d.rounded_rectangle((x0, y - 22, x0 + 820, y + 38), radius=18, fill=rgba(c.BLANCO, 30))
        if largo > 10:
            col = c.A if val == mx else c.B
            c.d.rounded_rectangle((x0, y - 22, x0 + largo, y + 38), radius=18, fill=col)
        v = val * k
        vs = (f"{v:,.0f}".replace(",", ".") if val >= 100 else (f"{v:.1f}" if val != int(val) else f"{v:.0f}"))
        c.texto(vs, min(x0 + largo + 20, 900), y + 8, F_TITULO, 54, c.BLANCO, ancla="lm", borde=5, alpha=255 * clamp(k * 3))


def v_icono(c, t, dur, args):
    nombre = args[0] if args else "?"
    etiqueta = args[1] if len(args) > 1 else ""
    k = ease_elastic(prog(t, 0.1, 1.3))
    flot = math.sin(t * 1.4) * 22
    rot = math.sin(t * 0.8) * 0.06
    c.brillo(CX, CY, 520, c.A, 70, 7)
    anillos_pulso(c, CX, CY, t, 300, 640, 2.6, 3, c.A, 4)
    # órbita de puntos
    for i in range(12):
        a = t * 0.5 + 2 * math.pi * i / 12
        c.circulo(CX + math.cos(a) * 470, CY + math.sin(a) * 470 * 0.92, 8, fill=rgba(c.B, 200))
    # sombra
    c.d.ellipse((CX - 220 * k, CY + 400, CX + 220 * k, CY + 440), fill=rgba((0, 0, 0), 90))
    icono(c, nombre, CX, CY + flot, 330 * k, rot)
    if etiqueta:
        ke = ease_back(prog(t, 0.7, 0.6))
        ls, ts = c.ajustar(etiqueta.upper(), F_TEXTO, 50, 900, 2)
        for i, l in enumerate(ls):
            c.chip(l, CX, CY + 530 + i * ts * 1.9, ts, fondo=c.A, alpha=255 * ke)


def v_tormenta(c, t, dur, args):
    etiqueta = args[0] if args else ""
    icono_extra = args[1] if len(args) > 1 else ""
    rng = random.Random(c.seed + 77)
    # nubes
    for i in range(9):
        x = (rng.uniform(-200, W + 200) + t * 25 * (1 + i % 3)) % (W + 500) - 250
        y = rng.uniform(150, 650)
        r = rng.uniform(140, 260)
        c.circulo(x, y, r, fill=rgba(mezcla(c.OSC, (90, 90, 110), 0.5), 170))
    if icono_extra:
        bob = math.sin(t * 1.5) * 18
        icono(c, icono_extra, CX, CY + 220 + bob, 260, math.sin(t * 1.1) * 0.12)
    # lluvia
    for _ in range(170):
        x0 = rng.uniform(-100, W + 200)
        y0 = rng.uniform(0, H)
        v = rng.uniform(1300, 2000)
        y = (y0 + t * v) % (H + 100) - 50
        x = x0 - (y / H) * 160
        c.d.line([(x, y), (x - 9, y + 40)], fill=rgba(c.BLANCO, 110), width=3)
    # rayo
    ciclo = 2.7
    fase = (t + rng.uniform(0, 1)) % ciclo
    if fase < 0.25:
        rr = random.Random(int((t + 3) / ciclo) * 31 + c.seed)
        x = rr.uniform(200, 880)
        pts = [(x, 80)]
        y = 80
        while y < 1150:
            y += rr.uniform(60, 130)
            x += rr.uniform(-90, 90)
            pts.append((x, y))
        a = 255 * (1 - fase / 0.25)
        c.d.rectangle((0, 0, W, H), fill=rgba(c.BLANCO, a * 0.28))
        c.d.line(pts, fill=rgba(c.BLANCO, a), width=12)
        c.d.line(pts, fill=rgba(c.A, a), width=5)
    if etiqueta:
        k = ease_back(prog(t, 0.4, 0.6))
        c.chip(etiqueta.upper(), CX, CY - 120, 50, alpha=255 * k)


def v_fuego(c, t, dur, args):
    etiqueta = args[0] if args else ""
    icono_extra = args[1] if len(args) > 1 else ""
    if icono_extra:
        icono(c, icono_extra, CX, CY - 40 + math.sin(t) * 10, 280, 0)
    # llamas
    base = H - 280
    for capa, (col, alt) in enumerate(((c.A, 520), (c.B, 380), ((255, 240, 200), 220))):
        pts = [(0, H)]
        for x in range(0, W + 31, 30):
            h = alt * (0.55 + 0.45 * abs(math.sin(x * 0.011 + t * (3 + capa) + capa * 2) * math.sin(x * 0.023 - t * 2.3)))
            pts.append((x, base - h + 300))
        pts.append((W, H))
        c.d.polygon(pts, fill=rgba(col, 210))
    # brasas
    rng = random.Random(c.seed + 13)
    for _ in range(90):
        x0 = rng.uniform(0, W)
        v = rng.uniform(120, 320)
        fase = rng.uniform(0, 10)
        y = H - ((t * v + fase * 200) % (H + 200))
        x = x0 + math.sin(t * 2 + fase) * 40
        al = 255 * clamp(y / H + 0.2)
        c.circulo(x, y, rng.uniform(3, 7), fill=rgba(c.B if rng.random() < 0.5 else c.A, al))
    if etiqueta:
        k = ease_back(prog(t, 0.4, 0.6))
        c.chip(etiqueta.upper(), CX, CY + 330, 50, alpha=255 * k)


def v_cita(c, t, dur, args):
    texto = args[0] if args else ""
    autor = args[1] if len(args) > 1 else ""
    k = ease_back(prog(t, 0, 0.6))
    c.texto("“", 170, 560, F_TITULO, 420 * k, c.A)
    lineas, tam = c.ajustar(texto, F_TEXTO, 70, 860, 7)
    total = sum(len(l) for l in lineas)
    revel = int(total * clamp((t - 0.3) / max(1.0, dur * 0.55)))
    y0 = CY - len(lineas) * tam * 1.3 / 2 + 40
    usado = 0
    for i, l in enumerate(lineas):
        visible = l[:max(0, revel - usado)]
        usado += len(l)
        if visible:
            c.texto(visible, 110, y0 + i * tam * 1.3, F_TEXTO, tam, c.BLANCO, ancla="lm", borde=5)
        if 0 < revel - (usado - len(l)) <= len(l) and (int(t * 3) % 2 == 0):
            cx = 110 + c.ancho(visible, F_TEXTO, tam) + 10
            c.d.rectangle((cx, y0 + i * tam * 1.3 - tam * 0.45, cx + 8, y0 + i * tam * 1.3 + tam * 0.45), fill=c.A)
    if autor:
        ka = ease_out(prog(t, dur * 0.6, 0.7))
        c.d.line([(110, y0 + len(lineas) * tam * 1.3 + 30), (110 + 120 * ka, y0 + len(lineas) * tam * 1.3 + 30)], fill=c.A, width=8)
        la, ta = c.ajustar("— " + autor, F_MEDIO, 48, 860, 2)
        for j, l in enumerate(la):
            c.texto(l, 110, y0 + len(lineas) * tam * 1.3 + 90 + j * ta * 1.2, F_MEDIO, ta, c.A, ancla="lm", alpha=255 * ka)


def v_lista(c, t, dur, args):
    titulo = args[0] if args else ""
    items = args[1:]
    if not items:
        return
    if titulo:
        kt = ease_back(prog(t, 0.1, 0.5))
        lt, tt = c.ajustar(titulo.upper(), F_TITULO, 80, 940, 2)
        for i, l in enumerate(lt):
            c.texto(l, CX, CY - 560 + i * tt * 1.08 - (1 - kt) * 40, F_TITULO, tt, c.A, borde=7, alpha=255 * clamp(kt))
    n = len(items)
    tramo = max(0.6, (dur * 0.7) / n)
    paso = min(230, 1000 / n)
    y0 = CY - (n - 1) * paso / 2 + 40
    for i, it in enumerate(items):
        k = ease_back(prog(t, 0.3 + i * tramo, 0.6))
        if k <= 0:
            continue
        y = y0 + i * paso
        x = 120 - (1 - k) * 600
        c.circulo(x + 50, y, 50, fill=c.A)
        c.texto(str(i + 1), x + 50, y + 2, F_TITULO, 64, (10, 10, 14))
        ls, ts = c.ajustar(it, F_TEXTO, 52, 760, 2)
        for j, l in enumerate(ls):
            c.texto(l, x + 130, y + (j - (len(ls) - 1) / 2) * ts * 1.2, F_TEXTO, ts, c.BLANCO, ancla="lm", borde=5)


def v_puntos(c, t, dur, args):
    try:
        resaltados = int(args[0])
        total = int(args[1])
    except (IndexError, ValueError):
        resaltados, total = 1, 100
    etiqueta = args[2] if len(args) > 2 else ""
    total = max(1, min(total, 400))
    resaltados = min(resaltados, total)
    cols = int(math.ceil(math.sqrt(total * 0.8)))
    filas = int(math.ceil(total / cols))
    paso = min(900 / cols, 950 / filas)
    r = paso * 0.36
    x0 = CX - (cols - 1) * paso / 2
    y0 = CY - (filas - 1) * paso / 2 - 30
    for i in range(total):
        fi, co = divmod(i, cols)
        x, y = x0 + co * paso, y0 + fi * paso
        k = ease_back(prog(t, 0.2 + (fi + co) * 0.025, 0.4))
        if k <= 0:
            continue
        es = i >= total - resaltados
        kc = ease_out(prog(t, 1.8, 0.8))
        col = mezcla(c.BLANCO, c.A, kc) if es else c.BLANCO
        rr = r * k * (1 + (0.25 * math.sin(t * 5) * kc if es else 0))
        c.circulo(x, y, rr, fill=rgba(col, 255 if es else 140))
    if etiqueta:
        ke = ease_back(prog(t, 2.2, 0.6))
        ls, ts = c.ajustar(etiqueta.upper(), F_TEXTO, 48, 900, 2)
        for i, l in enumerate(ls):
            c.chip(l, CX, y0 + filas * paso + 60 + i * ts * 1.9, ts, fondo=c.A, alpha=255 * ke)


def v_mito(c, t, dur, args):
    mito = args[0] if args else ""
    real = args[1] if len(args) > 1 else ""
    mitad = dur * 0.45
    if t < mitad:
        k = ease_back(prog(t, 0, 0.5))
        sx = 1.0
        if t > mitad - 0.3:
            sx = clamp((mitad - t) / 0.3)
        etiqueta, texto, col = "MITO", mito, (230, 60, 60)
        sello = ease_back(prog(t, mitad * 0.55, 0.4), 3)
    else:
        k = 1
        sx = ease_out(prog(t, mitad, 0.3))
        etiqueta, texto, col = "REALIDAD", real, (60, 200, 110)
        sello = ease_back(prog(t, mitad + 0.5, 0.4), 3)
    w, h = 860 * sx * k, 900 * k
    cy = CY - 20
    c.d.rounded_rectangle((CX - w / 2, cy - h / 2, CX + w / 2, cy + h / 2), radius=40, fill=rgba(c.OSC, 245), outline=col, width=10)
    if sx > 0.3:
        al = 255 * clamp((sx - 0.3) / 0.4)
        c.chip(etiqueta, CX, cy - h / 2 + 90, 64, fondo=col, color=(255, 255, 255), alpha=al, ruta=F_TITULO)
        ls, ts = c.ajustar(texto, F_TEXTO, 62, 720 * sx, 6)
        for i, l in enumerate(ls):
            c.texto(l, CX, cy - 120 + (i - (len(ls) - 1) / 2) * ts * 1.25 + 80, F_TEXTO, ts, c.BLANCO, alpha=al)
        if sello > 0:
            s = 160 * sello
            sy = cy + h / 2 - 150
            if etiqueta == "MITO":
                c.d.line([(CX - s, sy - s * 0.6), (CX + s, sy + s * 0.6)], fill=col, width=26)
                c.d.line([(CX - s, sy + s * 0.6), (CX + s, sy - s * 0.6)], fill=col, width=26)
            else:
                c.d.line([(CX - s * 0.7, sy), (CX - s * 0.15, sy + s * 0.5), (CX + s * 0.8, sy - s * 0.6)], fill=col, width=28, joint="curve")


def v_radar(c, t, dur, args):
    etiqueta = args[0] if args else ""
    R = 420
    cy = CY - 30
    c.circulo(CX, cy, R, fill=rgba(c.OSC, 200), outline=rgba(c.A, 255), width=6)
    for r in (R * 0.25, R * 0.5, R * 0.75):
        c.circulo(CX, cy, r, outline=rgba(c.A, 90), width=3)
    c.d.line([(CX - R, cy), (CX + R, cy)], fill=rgba(c.A, 90), width=3)
    c.d.line([(CX, cy - R), (CX, cy + R)], fill=rgba(c.A, 90), width=3)
    ang = (t * 1.6) % (2 * math.pi)
    for i in range(18):
        a0 = math.degrees(ang) - i * 3
        c.d.pieslice((CX - R, cy - R, CX + R, cy + R), a0 - 3, a0, fill=rgba(c.A, 130 - i * 7))
    rng = random.Random(c.seed + 3)
    for _ in range(7):
        a = rng.uniform(0, 2 * math.pi)
        d = rng.uniform(0.2, 0.9) * R
        diff = (ang - a) % (2 * math.pi)
        al = 255 * clamp(1 - diff / 2.5)
        bx, by = CX + math.cos(a) * d, cy + math.sin(a) * d
        c.circulo(bx, by, 14, fill=rgba(c.B, al))
        c.circulo(bx, by, 30 * (1 - al / 255) + 14, outline=rgba(c.B, al * 0.6), width=3)
    if etiqueta:
        k = ease_back(prog(t, 0.4, 0.6))
        c.chip(etiqueta.upper(), CX, cy + R + 110, 48, fondo=c.A, alpha=255 * k)


def _parse_lugar(s):
    # "Nombre@lat,lon"
    if "@" in s:
        nom, coords = s.split("@", 1)
        try:
            la, lo = coords.split(",")
            return nom.strip(), float(la), float(lo)
        except ValueError:
            pass
    return s.strip(), 0.0, 0.0


def v_ruta(c, t, dur, args):
    etiqueta = args[0] if args else ""
    lugares = [_parse_lugar(a) for a in args[1:]] or [("A", 0, 0), ("B", 10, 10)]
    lats = [l[1] for l in lugares]
    lons = [l[2] for l in lugares]
    clat, clon = (max(lats) + min(lats)) / 2, (max(lons) + min(lons)) / 2
    span = max(max(lats) - min(lats), (max(lons) - min(lons)) * 0.6, 25) * 1.6
    zoom = 1 + 0.08 * ease_in_out(prog(t, 0, dur))
    esc = 980 / span * zoom
    cy = CY - 20

    def P(la, lo):
        return CX + (lo - clon) * esc * 0.62, cy - (la - clat) * esc

    for la, lo in _tierra():
        x, y = P(la, lo)
        if -20 < x < W + 20 and 200 < y < 1600:
            c.circulo(x, y, max(3, esc * 0.9), fill=rgba(c.B, 110))
    n = len(lugares)
    k = clamp((t - 0.6) / max(1.0, dur * 0.7))
    tot = k * (n - 1)
    for i in range(n - 1):
        f = clamp(tot - i)
        if f <= 0:
            break
        (x1, y1), (x2, y2) = P(*lugares[i][1:]), P(*lugares[i + 1][1:])
        mx, my = (x1 + x2) / 2, (y1 + y2) / 2 - abs(x2 - x1) * 0.25 - 60
        pts = []
        for s in range(0, 41):
            u = s / 40 * f
            x = (1 - u) ** 2 * x1 + 2 * (1 - u) * u * mx + u * u * x2
            y = (1 - u) ** 2 * y1 + 2 * (1 - u) * u * my + u * u * y2
            pts.append((x, y))
        c.d.line(pts, fill=c.A, width=9, joint="curve")
        if f < 1:
            c.brillo(pts[-1][0], pts[-1][1], 50, c.A, 200)
            c.circulo(pts[-1][0], pts[-1][1], 14, fill=c.BLANCO)
    for i, (nom, la, lo) in enumerate(lugares):
        x, y = P(la, lo)
        ap = ease_back(prog(t, 0.3 + (i / max(1, n - 1)) * dur * 0.7, 0.5))
        if ap > 0:
            c.circulo(x, y, 20 * ap, fill=c.A, outline=c.BLANCO, width=5)
            c.texto(nom.upper(), x, y + 60, F_TEXTO, 40, c.BLANCO, borde=5, alpha=255 * clamp(ap))
    if etiqueta:
        ke = ease_back(prog(t, 0.2, 0.6))
        c.chip(etiqueta.upper(), CX, 1450, 46, fondo=c.A, alpha=255 * ke)


_GLIFOS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"


def v_codigo(c, t, dur, args):
    etiqueta = args[0] if args else ""
    rng = random.Random(c.seed + 21)
    tam = 44
    for col in range(0, W, 46):
        v = rng.uniform(250, 600)
        y0 = rng.uniform(0, H)
        largo = rng.randint(8, 20)
        cab = (y0 + t * v) % (H + largo * tam) - largo * tam * 0.2
        for j in range(largo):
            y = cab - j * tam
            if y < -tam or y > H + tam:
                continue
            ch = _GLIFOS[(int(t * 8) + col * 7 + j * 13 + int(y0)) % len(_GLIFOS)]
            al = 255 * (1 - j / largo)
            colr = c.BLANCO if j == 0 else c.A
            c.texto(ch, col + 20, y, F_MEDIO, tam * 0.8, colr, alpha=al * 0.8)
    if etiqueta:
        k = ease_back(prog(t, 0.3, 0.6))
        c.d.rectangle((0, CY - 130, W, CY + 130), fill=rgba((0, 0, 0), 200 * k))
        lineas, ts = c.ajustar(etiqueta.upper(), F_TITULO, 120, 960, 2)
        for i, l in enumerate(lineas):
            c.texto(l, CX, CY + (i - (len(lineas) - 1) / 2) * ts * 1.05, F_TITULO, ts, c.A, alpha=255 * k)


def v_versus(c, t, dur, args):
    a = args[0] if args else "A"
    b = args[1] if len(args) > 1 else "B"
    ia = args[2] if len(args) > 2 else ""
    ib = args[3] if len(args) > 3 else ""
    k = ease_out(prog(t, 0, 0.6))
    # diagonal partida
    off = (1 - k) * 700
    c.d.polygon([(0 - off, 0), (W * 0.62 - off, 0), (W * 0.38 - off, H), (0 - off, H)], fill=rgba(c.A, 70))
    c.d.polygon([(W * 0.62 + off, 0), (W + off, 0), (W + off, H), (W * 0.38 + off, H)], fill=rgba(c.B, 70))
    yA, yB = CY - 300, CY + 300
    if ia:
        icono(c, ia, 300 - off, yA - 30 + math.sin(t * 1.5) * 15, 170)
    if ib:
        icono(c, ib, 780 + off, yB - 30 + math.sin(t * 1.5 + 1) * 15, 170)
    la, ta = c.ajustar(a.upper(), F_TITULO, 96, 560, 2)
    for i, l in enumerate(la):
        c.texto(l, 330 - off, yA + 200 + i * ta, F_TITULO, ta, c.BLANCO, borde=7)
    lb, tb = c.ajustar(b.upper(), F_TITULO, 96, 560, 2)
    for i, l in enumerate(lb):
        c.texto(l, 750 + off, yB + 200 + i * tb, F_TITULO, tb, c.BLANCO, borde=7)
    kv = ease_elastic(prog(t, 0.4, 1.0))
    c.circulo(CX, CY, 110 * kv, fill=c.BLANCO)
    c.texto("VS", CX, CY + 4, F_TITULO, 120 * kv, (10, 10, 14))


def v_final(c, t, dur, args):
    texto = args[0] if args else "¿Te gustó esta historia?"
    sub = args[1] if len(args) > 1 else "Sígueme para más"
    particulas_flotando(c, t, 60, c.A, 80, (3, 8), 200, c.seed)
    k = ease_back(prog(t, 0.2, 0.7))
    ls, ts = c.ajustar(texto.upper(), F_TITULO, 140, 940, 3)
    for i, l in enumerate(ls):
        c.texto(l, CX, CY - 200 + i * ts * 1.05, F_TITULO, ts * (0.5 + 0.5 * k), c.BLANCO, borde=9, alpha=255 * clamp(k))
    ks = ease_back(prog(t, 0.9, 0.6))
    c.chip(sub, CX, CY - 200 + len(ls) * ts * 1.05 + 80, 52, fondo=c.A, alpha=255 * ks)
    # corazón latiendo
    lat = 1 + 0.12 * abs(math.sin(t * 3))
    icono(c, "corazon", CX, CY + 560, 120 * lat * ks)


VISUALES = {
    "titulo": v_titulo, "numero": v_numero, "reloj": v_reloj, "linea": v_linea, "globo": v_globo,
    "espacio": v_espacio, "oceano": v_oceano, "barras": v_barras, "icono": v_icono, "tormenta": v_tormenta,
    "fuego": v_fuego, "cita": v_cita, "lista": v_lista, "puntos": v_puntos, "mito": v_mito, "radar": v_radar,
    "ruta": v_ruta, "codigo": v_codigo, "versus": v_versus, "final": v_final,
}
