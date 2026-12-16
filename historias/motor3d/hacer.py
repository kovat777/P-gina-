"""Convierte un guion 3D (.txt) en video vertical con personajes animados.

Uso:  python3 hacer.py ../guiones3d/01-tdah.txt [--prueba N] [--workers 4]

Voz: si existe la carpeta ../audio/<nombre>/ con esc00.mp3, esc01.mp3... (voz Cillian
de Higgsfield) se usan esos archivos. Si no, se genera con Kokoro (voz em_alex).
"""
import argparse
import json
import math
import os
import re
import shlex
import subprocess
import sys
import time

import numpy as np

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(AQUI, "..", "motor"))
import render as R2D  # música y efectos de sonido  # noqa: E402

SR = 44100
FPS = 30
KOKORO_DIR = os.environ.get("KOKORO_DIR", os.path.join(AQUI, "..", "voz", "kokoro"))


# ---------------------------------------------------------------- guion
def num(s):
    try:
        return float(s)
    except ValueError:
        return None


def parse_pos(s):
    p = [float(v) for v in s.split(",")]
    return p + [0.0] * (2 - len(p))


def leer(ruta):
    meta = {"titulo": "", "corto": "", "musica": "misterio", "acento": "#ffd23f"}
    personajes = {}
    escenas = []
    sc = None
    for linea in open(ruta, encoding="utf-8"):
        s = linea.strip()
        if not s or s.startswith("#"):
            continue
        if sc is None and not s.startswith("=="):
            m = re.match(r"^personaje\s+(\w+)\s*:\s*(.*)$", s)
            if m:
                d = {}
                for kv in m.group(2).split("|"):
                    if "=" in kv:
                        k, v = kv.split("=", 1)
                        v = v.strip()
                        d[k.strip()] = (v == "si") if v in ("si", "no") else (num(v) if num(v) is not None and k.strip() == "escala" else v)
                personajes[m.group(1)] = d
                continue
            m = re.match(r"^(\w+)\s*:\s*(.+)$", s)
            if m:
                meta[m.group(1)] = m.group(2).strip()
                continue
        if s.startswith("=="):
            sc = {"actores": {}, "props": [], "texto": "", "fx": []}
            for kv in s[2:].split("|"):
                if "=" not in kv:
                    continue
                k, v = [x.strip() for x in kv.split("=", 1)]
                if k == "fx":
                    sc["fx"] = [x.strip() for x in v.split(",") if x.strip()]
                elif k in ("multitud",):
                    sc[k] = int(v)
                elif k in ("flash", "sacudida"):
                    sc[k] = v
                else:
                    sc[k] = v
            escenas.append(sc)
        elif s.startswith(">") and sc is not None:
            sc.setdefault("_acc", []).append(s[1:].strip())
        elif s.startswith("+") and sc is not None:
            sc["props"].append(s[1:].strip())
        elif s.startswith("*") and sc is not None:
            sc.setdefault("_stk", []).append(s[1:].strip())
        elif s.startswith("!") and sc is not None:
            sc.setdefault("_gol", []).append(s[1:].strip())
        elif sc is not None:
            sc["texto"] = (sc["texto"] + " " + s).strip()
    return meta, personajes, escenas


_PAL = []   # palabras de la escena actual [w, t0, t1] (ya con desfase)


def norm(w):
    import unicodedata
    w = unicodedata.normalize("NFD", w.lower())
    return re.sub(r"[^a-z0-9ñ]", "", "".join(c for c in w if unicodedata.category(c) != "Mn"))


def tiempo(v, dur):
    v = v.strip()
    if v.startswith("~"):
        m = re.match(r"^~([^#+\-]+)(?:#(\d+))?([+\-][\d\.]+)?$", v)
        clave, nth, off = norm(m.group(1)), int(m.group(2) or 1), float(m.group(3) or 0)
        hits = [p for p in _PAL if norm(p[0]).startswith(clave)]
        if len(hits) < nth:
            raise SystemExit(f"palabra no encontrada: {v} en: {' '.join(p[0] for p in _PAL)[:120]}")
        return round(hits[nth - 1][1] + off, 3)
    if v.endswith("%"):
        return float(v[:-1]) / 100 * dur
    return float(v)


def resolver_escena(sc, dur, offset_voz):
    """Convierte acciones y props de texto a estructuras con tiempos en segundos."""
    actores = {}
    for linea in sc.get("_acc", []):
        partes = shlex.split(linea)
        aid, accion = partes[0], partes[1]
        resto = partes[2:]
        a = {"accion": accion, "ini": 0.0}
        pos = []
        i = 0
        while i < len(resto):
            r = resto[i]
            if r.startswith("@"):
                a["ini"] = tiempo(r[1:], dur)
            elif "=" in r:
                k, v = r.split("=", 1)
                a[k] = num(v) if num(v) is not None else v
            elif r == ">":
                pass
            elif re.match(r"^-?[\d\.]+(,-?[\d\.]+)?$", r):
                pos.append(parse_pos(r))
            i += 1
        lst = actores.setdefault(aid, [])
        prev = None
        if lst:
            # posición final de la acción anterior
            for b in lst[::-1]:
                if "x1" in b:
                    prev = (b["x1"], b["z1"])
                    break
                if "pos" in b:
                    prev = tuple(b["pos"])
                    break
        if accion in ("camina", "corre"):
            if len(pos) >= 2:
                (a["x0"], a["z0"]), (a["x1"], a["z1"]) = pos[0], pos[1]
            elif len(pos) == 1:
                a["x0"], a["z0"] = prev if prev else (pos[0][0], pos[0][1])
                a["x1"], a["z1"] = pos[0]
        elif accion in ("gira", "mira"):
            if pos:
                a["ang"] = math.radians(pos[0][0])
            else:
                a["ang"] = 0.0
        else:
            if pos:
                a["pos"] = pos[0]
                a["accion_pos"] = True
        lst.append(a)
    # orden por tiempo y posición base
    for aid, lst in actores.items():
        lst.sort(key=lambda b: b["ini"])
        for b in lst:
            if "pos" in b:
                b.setdefault("x1", b["pos"][0])
                b.setdefault("z1", b["pos"][1])
        if lst and "pos" not in lst[0] and "x0" in lst[0]:
            lst[0]["pos"] = [lst[0]["x0"], lst[0]["z0"]]
        # teletransporte para acciones con posición
        nuevas = []
        for b in lst:
            if b.get("accion_pos") and b is not lst[0]:
                nuevas.append({"accion": "teleporta", "ini": b["ini"] - 0.001, "x1": b["pos"][0], "z1": b["pos"][1]})
            nuevas.append(b)
        actores[aid] = sorted(nuevas, key=lambda b: b["ini"])
    props = []
    for linea in sc.get("props", []):
        partes = shlex.split(linea)
        p = {"nombre": partes[0]}
        for r in partes[1:]:
            if "=" in r:
                k, v = r.split("=", 1)
                if k in ("ini", "fin"):
                    p[k] = tiempo(v, dur)
                else:
                    p[k] = num(v) if num(v) is not None else v
            elif re.match(r"^-?[\d\.]+,-?[\d\.]+(,-?[\d\.]+)?$", r):
                c = [float(x) for x in r.split(",")]
                p["x"], p["y"] = c[0], c[1]
                p["z"] = c[2] if len(c) > 2 else 0
            else:
                p["anim"] = r
        props.append(p)
    stk = []
    for linea in sc.get("_stk", []):
        partes = shlex.split(linea)
        e = {"e": partes[0]}
        for r in partes[1:]:
            if r.startswith("@"):
                e["ini"] = tiempo(r[1:], dur)
            elif "=" in r:
                k, v = r.split("=", 1)
                e[k] = tiempo(v, dur) if k == "fin" else (num(v) if num(v) is not None else v)
        e.setdefault("ini", 0.4)
        stk.append(e)
    gol = []
    for linea in sc.get("_gol", []):
        m = re.match(r"^(.*?)\s+@(\S+)(.*)$", linea)
        g = {"txt": m.group(1).strip(), "ini": tiempo(m.group(2), dur)}
        for kv in shlex.split(m.group(3)):
            k, v = kv.split("=", 1)
            g[k] = num(v) if num(v) is not None else v
        gol.append(g)
    out = {k: v for k, v in sc.items() if not k.startswith("_") and k not in ("props", "texto")}
    out["stickers"] = stk
    out["golpes"] = gol
    out["actores"] = actores
    out["props"] = props
    for k in ("flash", "sacudida"):
        if k in out:
            out[k] = tiempo(out[k], dur)
    return out


# ---------------------------------------------------------------- voz
_kok = None


def kokoro():
    global _kok
    if _kok is None:
        import warnings
        warnings.filterwarnings("ignore")
        from kokoro_onnx import Kokoro
        _kok = Kokoro(os.path.join(KOKORO_DIR, "kokoro-v1.0.onnx"), os.path.join(KOKORO_DIR, "voices-v1.0.bin"))
    return _kok


def frases(texto):
    return [p for p in re.split(r"(?<=[\.\!\?…:;])\s+", texto.strip()) if p.strip()]


def leer_audio(ruta, tempo=1.0):
    af = ["-af", f"atempo={tempo}"] if abs(tempo - 1) > 1e-3 else []
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", ruta] + af + ["-f", "f32le", "-ac", "1", "-ar", str(SR), "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).copy()


def recortar(a):
    env = np.abs(a) > 0.01
    if env.any():
        i0 = max(0, np.argmax(env) - int(0.03 * SR))
        i1 = min(len(a), len(a) - np.argmax(env[::-1]) + int(0.08 * SR))
        a = a[i0:i1]
    return a


def tiempos_palabras(texto, dur, t0):
    ws = texto.split()
    pesos = []
    for w in ws:
        p = max(1, len(re.findall(r"[aeiouáéíóúü]+", w.lower()))) + len(re.findall(r"\d", w)) * 1.6 + 0.4
        if re.search(r"[,;:]$", w):
            p += 1.2
        if re.search(r"[\.\!\?…]$", w):
            p += 1.8
        pesos.append(p)
    tot = sum(pesos) or 1
    acc, out = 0.0, []
    for w, p in zip(ws, pesos):
        ini = t0 + dur * acc / tot
        acc += p
        fin = t0 + dur * (acc - (1.2 if re.search(r"[,;:\.\!\?…]$", w) else 0)) / tot
        out.append([w, ini, max(ini + 0.05, fin)])
    return out


_whisper = None if os.environ.get("WHISPER") else False


def alinear(texto, a):
    """Tiempos reales de cada palabra del guion con faster-whisper (caché en disco)."""
    import hashlib, pickle
    cache = os.path.join(os.environ.get("TMP_RENDER", "/tmp"), "wh_" + hashlib.md5(a.tobytes()[:400000] + texto.encode() + str(len(a)).encode()).hexdigest() + ".pkl")
    if os.path.exists(cache):
        return pickle.load(open(cache, "rb"))
    global _whisper
    try:
        if _whisper is False:
            raise RuntimeError("whisper no disponible")
        if _whisper is None:
            from faster_whisper import WhisperModel
            _whisper = WhisperModel(os.environ.get("WHISPER", "small"), device="cpu", compute_type="int8")
        a16 = np.interp(np.arange(0, len(a), SR / 16000), np.arange(len(a)), a).astype(np.float32)
        segs, _ = _whisper.transcribe(a16, language="es", word_timestamps=True, beam_size=1, initial_prompt=texto[:200])
        wh = [(norm(w.word), w.start, w.end) for sg in segs for w in sg.words if norm(w.word)]
    except Exception as e:
        if _whisper is not False:
            print("  (sin whisper, alineo por pausas:", str(e)[:80], ")")
        _whisper = False
        return alinear_pausas(texto, a)
    est = tiempos_palabras(texto, len(a) / SR, 0.0)
    ws = [norm(w) for w in texto.split()]
    import difflib
    sm = difflib.SequenceMatcher(None, ws, [x[0] for x in wh], autojunk=False)
    fijo = {}
    for blk in sm.get_matching_blocks():
        for k in range(blk.size):
            fijo[blk.a + k] = wh[blk.b + k][1:]
    # interpolar las que no coinciden entre anclas vecinas
    out = []
    for i, (w, e0, e1) in enumerate(est):
        if i in fijo:
            out.append([w, fijo[i][0], max(fijo[i][0] + 0.05, fijo[i][1])])
            continue
        prev = max([j for j in fijo if j < i], default=None)
        nxt = min([j for j in fijo if j > i], default=None)
        ta = fijo[prev][1] if prev is not None else 0.0
        tb = fijo[nxt][0] if nxt is not None else len(a) / SR
        ea = est[prev][2] if prev is not None else 0.0
        eb = est[nxt][1] if nxt is not None else len(a) / SR
        f0 = (e0 - ea) / max(1e-3, eb - ea)
        f1 = (e1 - ea) / max(1e-3, eb - ea)
        out.append([w, ta + f0 * (tb - ta), ta + f1 * (tb - ta)])
    print(f"  alineadas {len(fijo)}/{len(ws)} palabras", flush=True)
    pickle.dump(out, open(cache, "wb"))
    return out


def alinear_pausas(texto, a):
    """Sin internet: ajusta la estimación de tiempos a los silencios reales de la voz (pausas = puntuación)."""
    dur = len(a) / SR
    est = tiempos_palabras(texto, dur, 0.0)
    h = int(0.01 * SR)
    rms = np.array([np.sqrt(np.mean(a[i:i + h] ** 2)) for i in range(0, len(a) - h, h)])
    umbral = max(0.008, np.percentile(rms, 90) * 0.06)
    sil, i0 = [], None
    for k, v in enumerate(list(rms) + [1]):
        if v < umbral and i0 is None:
            i0 = k
        elif v >= umbral and i0 is not None:
            if k - i0 >= 12 and i0 > 0:
                sil.append((i0 * 0.01, k * 0.01))
            i0 = None
    # anclas: palabra con puntuación -> silencio más cercano (orden monótono)
    anclas = [(0.0, 0.0)]
    j = 0
    for i, (w, e0, e1) in enumerate(est[:-1]):
        if not re.search(r"[,;:\.\!\?…]$", w):
            continue
        mejor = None
        for m in range(j, len(sil)):
            s0, s1 = sil[m]
            if s0 > e1 + 1.2:
                break
            if abs(s0 - e1) < 1.2 and (mejor is None or abs(s0 - e1) < abs(sil[mejor][0] - e1)):
                mejor = m
        if mejor is not None:
            s0, s1 = sil[mejor]
            anclas.append((e1, s0))           # fin de palabra -> inicio del silencio
            anclas.append((est[i + 1][1], s1))  # siguiente palabra -> fin del silencio
            j = mejor + 1
    anclas.append((dur, dur))
    xs = np.array([x for x, _ in anclas]); ys = np.array([y for _, y in anclas])
    orden = np.argsort(xs, kind="stable"); xs, ys = xs[orden], np.maximum.accumulate(ys[orden])
    f = lambda x: float(np.interp(x, xs, ys))
    return [[w, f(e0), max(f(e0) + 0.05, f(e1))] for w, e0, e1 in est]


def voz_escena(texto, idx, carpeta_audio, velocidad, tempo=1.0):
    """Devuelve (audio, palabras relativas)."""
    if carpeta_audio:
        for ext in ("mp3", "wav"):
            f = os.path.join(carpeta_audio, f"esc{idx:02d}.{ext}")
            if os.path.exists(f):
                a = recortar(leer_audio(f, tempo))
                return a, alinear(texto, a)
    import hashlib, pickle
    cache = os.path.join(os.environ.get("TMP_RENDER", "/tmp"), "kok_" + hashlib.md5((texto + str(velocidad) + os.environ.get("VOZ_KOKORO", "em_alex")).encode()).hexdigest() + ".pkl")
    if os.path.exists(cache):
        return pickle.load(open(cache, "rb"))
    k = kokoro()
    trozos, pal, t = [], [], 0.0
    pausa = np.zeros(int(0.22 * SR), np.float32)
    for fr in frases(texto):
        s, sr = k.create(fr, voice=os.environ.get("VOZ_KOKORO", "em_alex"), speed=velocidad, lang="es")
        s = np.asarray(s, np.float32)
        n = int(len(s) * SR / sr)
        a = np.interp(np.linspace(0, len(s) - 1, n), np.arange(len(s)), s).astype(np.float32)
        a = recortar(a)
        pal += tiempos_palabras(fr, len(a) / SR, t)
        trozos += [a, pausa]
        t += len(a) / SR + len(pausa) / SR
    res = (np.concatenate(trozos[:-1]), pal)
    pickle.dump(res, open(cache, "wb"))
    return res


def ritmo(dur, bpm=105, semilla=1):
    """Batería simple (bombo, caja, platillo) para dar energía."""
    rg = np.random.default_rng(semilla)
    n = int(dur * SR)
    out = np.zeros(n + SR, np.float32)
    tt = np.arange(int(0.35 * SR)) / SR
    kick = (np.sin(2 * np.pi * np.cumsum(45 + 90 * np.exp(-tt * 30)) / SR) * np.exp(-tt * 9)).astype(np.float32)
    ts = np.arange(int(0.2 * SR)) / SR
    snare = (rg.standard_normal(len(ts)) * np.exp(-ts * 22) * 0.6 + np.sin(2 * np.pi * 190 * ts) * np.exp(-ts * 30) * 0.5).astype(np.float32)
    th = np.arange(int(0.05 * SR)) / SR
    hat = np.diff(rg.standard_normal(len(th) + 1)).astype(np.float32) * np.exp(-th * 90).astype(np.float32) * 0.25
    paso = 60 / bpm / 2  # corcheas
    k = 0
    while k * paso < dur:
        i = int(k * paso * SR)
        b = k % 16
        if b in (0, 6, 8, 11):
            out[i:i + len(kick)] += kick
        if b in (4, 12):
            out[i:i + len(snare)] += snare
        out[i:i + len(hat)] += hat * (1.0 if k % 2 else 0.6)
        k += 1
    return out[:n] * 0.5


def pop(tono=1.0):
    """Sonido corto tipo 'bloop' para cuando aparece una imagen."""
    d = 0.12
    tt = np.arange(int(d * SR)) / SR
    f = 380 * tono + 900 * tono * tt / d
    return (np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-tt * 28) * 0.9).astype(np.float32)


# ---------------------------------------------------------------- principal
def hacer(ruta, prueba=0, workers=4, salida_dir=None):
    t0 = time.time()
    nombre = os.path.splitext(os.path.basename(ruta))[0]
    meta, personajes, escenas = leer(ruta)
    for k, sc in enumerate(escenas):
        sc["_idx"] = k
    if meta.get("escenas"):
        sel = [int(x) for x in meta["escenas"].split(",")]
        escenas = [escenas[k] for k in sel]
    if prueba:
        escenas = escenas[:prueba]
    carpeta_audio = os.path.join(AQUI, "..", "audio", nombre)
    if not os.path.isdir(carpeta_audio):
        carpeta_audio = None
    vel = float(meta.get("velocidad", 1.0))
    pre0, pre, post = (0.3, 0.12, 0.3) if meta.get("vivo") else (0.6, 0.35, 0.55)
    t = 0.0
    datos_esc = []
    audios = []
    for i, sc in enumerate(escenas):
        a, pal = voz_escena(sc["texto"], sc["_idx"], carpeta_audio, vel, float(meta.get("tempo", 1.0)))
        p0 = pre0 if i == 0 else pre
        extra = float(sc.get("extra", 0))
        if i == len(escenas) - 1:
            extra = max(extra, 2.0)
        dur = round((p0 + len(a) / SR + post + extra) * FPS) / FPS
        global _PAL
        _PAL = [[w, a1 + p0, b1 + p0] for (w, a1, b1) in pal]
        res = resolver_escena(sc, dur, p0)
        res["ini"] = t
        res["dur"] = dur
        res["palabras"] = _PAL
        datos_esc.append(res)
        audios.append((t + p0, a))
        t += dur
    total = t
    print(f"[{nombre}] {len(escenas)} escenas, {total:.1f}s, voz {'Cillian' if carpeta_audio else 'Kokoro'} ({time.time() - t0:.0f}s)", flush=True)
    # pista de voz + envolvente para la boca
    n = int(math.ceil(total * SR)) + SR
    voz = np.zeros(n, np.float32)
    for (ini, a) in audios:
        i0 = int(ini * SR)
        voz[i0:i0 + len(a)] += a[: n - i0]
    voz *= 0.9 / (np.abs(voz).max() + 1e-6)
    paso = SR // FPS
    nfr = int(math.ceil(total * FPS)) + 2
    env = np.array([np.sqrt(np.mean(voz[k * paso:(k + 1) * paso] ** 2)) if k * paso < n else 0 for k in range(nfr)])
    env = env / (np.percentile(env[env > 0], 95) + 1e-6) if (env > 0).any() else env
    env = np.clip(env, 0, 1.2)
    env = np.convolve(env, [0.25, 0.5, 0.25], mode="same")
    data = {"vivo": bool(meta.get("vivo")), "plano": float(meta.get("plano", 2.4)), "fps": FPS, "W": 1080, "H": 1920, "total": total, "corto": meta.get("corto", ""), "acento": meta.get("acento", "#ffd23f"),
            "personajes": personajes, "escenas": datos_esc, "env": [round(float(x), 3) for x in env]}
    tmp = os.environ.get("TMP_RENDER", "/tmp")
    jpath = os.path.join(tmp, nombre + ".json")
    json.dump(data, open(jpath, "w"), ensure_ascii=False)
    if os.environ.get("SOLOJSON"):
        print("json:", jpath, [round(e["ini"], 1) for e in datos_esc])
        return
    # audio final: voz + música + efectos
    musica = R2D.generar_musica(meta.get("musica", "misterio"), n / SR + 1, semilla=sum(map(ord, nombre)) % 1000)
    musica = musica[:n] if len(musica) >= n else np.pad(musica, (0, n - len(musica)))
    sfx = np.zeros(n, np.float32)
    wh = R2D.whoosh()
    for k, e in enumerate(datos_esc):
        if k == 0:
            b = R2D.boom()
            sfx[:len(b)] += b * 0.8
            continue
        i0 = max(0, int((e["ini"] - 0.25) * SR))
        sfx[i0:i0 + len(wh)] += wh[: n - i0] * 0.5
        for st in e.get("stickers", []):
            j = int((e["ini"] + st["ini"]) * SR)
            pp = pop(1.0 + (hash(st["e"]) % 5) * 0.12)
            sfx[j:j + len(pp)] += pp[: max(0, n - j)] * 0.55
        for gl in e.get("golpes", []):
            j = int((e["ini"] + gl["ini"]) * SR)
            b = R2D.boom(0.9)
            sfx[j:j + len(b)] += b[: max(0, n - j)] * 0.75
        for key in ("flash", "sacudida"):
            if key in e:
                b = R2D.boom(1.2)
                j = int((e["ini"] + e[key]) * SR)
                sfx[j:j + len(b)] += b[: max(0, n - j)] * 0.8
    ev = np.repeat(np.convolve(np.abs(voz[::100]), np.ones(110) / 110, mode="same"), 100)[:n]
    ev = np.pad(ev, (0, n - len(ev)), mode="edge") if len(ev) < n else ev
    ev = np.clip(ev / (ev.max() + 1e-6) * 3, 0, 1)
    if meta.get("vivo"):
        rt = ritmo(n / SR, semilla=len(nombre))[:n]
        musica = musica * 0.8 + np.pad(rt, (0, n - len(rt)))
    mezcla = voz + musica * (0.22 - 0.13 * ev) + sfx * 0.4
    mezcla /= max(1.0, np.abs(mezcla).max() / 0.97)
    wav = os.path.join(tmp, nombre + ".wav")
    import wave
    with wave.open(wav, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes((np.clip(mezcla, -1, 1) * 32767).astype(np.int16).tobytes())
    mudo = os.path.join(tmp, nombre + "_mudo.mp4")
    subprocess.run(["node", os.path.join(AQUI, "render.js"), jpath, mudo, str(workers)], check=True)
    salida_dir = salida_dir or os.path.join(AQUI, "..", "videos3d")
    os.makedirs(salida_dir, exist_ok=True)
    final = os.path.join(salida_dir, nombre + ("-prueba" if prueba else "") + ".mp4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", mudo, "-i", wav, "-c:v", "copy", "-c:a", "aac", "-b:a", "160k",
                    "-shortest", "-movflags", "+faststart", final], check=True)
    for f in (mudo, wav):
        os.remove(f)
    print(f"[{nombre}] listo: {final} ({time.time() - t0:.0f}s)", flush=True)
    return final


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("guiones", nargs="+")
    ap.add_argument("--prueba", type=int, default=0)
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--salida")
    a = ap.parse_args()
    for g in a.guiones:
        hacer(g, a.prueba, a.workers, a.salida)
