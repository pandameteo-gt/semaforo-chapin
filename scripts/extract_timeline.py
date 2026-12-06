#!/usr/bin/env python3
"""
El Semáforo Chapín — extracción de la cronología municipal desde el video original.

Pasos:
  1. Lee el GeoJSON de los 340 municipios.
  2. Registra (alinea) el mapa del video con la cartografía real:
     a) ajuste de silueta (IoU) y b) refinamiento con los límites oscuros del video.
  3. Detecta los instantes de cambio de color (diferencia entre fotogramas).
  4. Para cada estado, muestrea los píxeles interiores de cada municipio
     y los clasifica como verde / amarillo / rojo (tono HSV, voto mayoritario).
  5. Calcula el desfase entre el audio del video y el MP3 (correlación cruzada),
     para que audio.currentTime sea el reloj maestro.
  6. Escribe data/timeline.json (compacto) y un informe de calidad.

Uso:
  python3 scripts/extract_timeline.py --video 1000429871.mp4 \
      --geojson data/municipios.geojson --audio assets/audio/semaforo.mp3 \
      --out data/timeline.json --report data/timeline_report.json

Requisitos: Python 3, numpy, scipy, opencv-python, ffmpeg en el PATH.
"""
import argparse, json, subprocess, tempfile, os
import numpy as np
import cv2
from scipy.optimize import minimize

COLORS = ["v", "a", "r"]  # verde, amarillo, rojo


# ---------------------------------------------------------------- geometría
def load_geo(path):
    g = json.load(open(path, encoding="utf-8"))
    feats = []
    for f in g["features"]:
        gm = f["geometry"]
        polys = gm["coordinates"] if gm["type"] == "MultiPolygon" else [gm["coordinates"]]
        feats.append({"props": f["properties"],
                      "polys": [[np.asarray(r, float) for r in p] for p in polys]})
    return feats


def merc_y(lat):
    return np.degrees(np.log(np.tan(np.pi / 4 + np.radians(lat) / 2)))


class Projector:
    """Mercator + escala/offset independientes en x e y (píxeles del video)."""
    def __init__(self, feats):
        pts = np.vstack([r for f in feats for p in f["polys"] for r in p])
        self.x0 = pts[:, 0].min()
        self.y1 = merc_y(pts[:, 1]).max()
        self.span = (pts[:, 0].max() - self.x0, self.y1 - merc_y(pts[:, 1]).min())

    def __call__(self, ring, p):
        sx, sy, ox, oy = p
        return np.c_[ox + (ring[:, 0] - self.x0) * sx, oy + (self.y1 - merc_y(ring[:, 1])) * sy]


def fill(feats, proj, p, size, scale=1, idx=None):
    img = np.zeros((size[1] * scale, size[0] * scale), np.uint8)
    for f in (feats if idx is None else [feats[idx]]):
        for poly in f["polys"]:
            rings = [np.round(proj(r, p) * scale * 16).astype(np.int32) for r in poly]
            cv2.fillPoly(img, rings[:1], 1, shift=4)
            if len(rings) > 1:
                cv2.fillPoly(img, rings[1:], 0, shift=4)
    return img


# ---------------------------------------------------------------- video
def read_frames(path):
    cap = cv2.VideoCapture(path)
    fps = cap.get(cv2.CAP_PROP_FPS)
    frames = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        frames.append(f)
    return np.array(frames), fps


def register(feats, frames):
    h, w = frames.shape[1:3]
    proj = Projector(feats)
    sub = frames[::37].astype(int)
    bgc = frames[0, 2, 2].astype(int)
    mask = ((np.abs(sub - bgc).sum(-1) > 60).mean(0) > 0.5).astype(np.int64)
    ys, xs = np.where(mask)
    p0 = [(xs.max() - xs.min()) / proj.span[0], (ys.max() - ys.min()) / proj.span[1], xs.min(), ys.min()]

    def iou(p):
        im = fill(feats, proj, p, (w, h)).astype(np.int64)
        return -float((im & mask).sum()) / float((im | mask).sum())
    r1 = minimize(iou, p0, method="Nelder-Mead", options={"xatol": 1e-3, "fatol": 1e-5, "maxiter": 600})

    sub = frames[::23].astype(int)
    mx, mn = sub.max(-1), sub.min(-1)
    border = ((mx < 110) & (mx - mn < 45)).mean(0).astype(np.float32)
    S = 4
    bs = cv2.GaussianBlur(cv2.resize(border, (w * S, h * S)), (0, 0), S * 0.8)
    rings = [r for f in feats for poly in f["polys"] for r in poly]

    def edge(p):
        im = np.zeros((h * S, w * S), np.uint8)
        cv2.polylines(im, [np.round(proj(r, p) * S * 16).astype(np.int32) for r in rings], True, 1, 1, shift=4)
        return -float((bs * im).sum() / im.sum())
    r2 = minimize(edge, r1.x, method="Nelder-Mead", options={"xatol": 1e-3, "fatol": 1e-6, "maxiter": 800})
    return proj, r2.x, {"iou_silueta": float(-r1.fun), "score_bordes": float(-r2.fun), "params": [float(v) for v in r2.x]}


def change_frames(frames, thr=12.0):
    d = np.array([np.abs(frames[i + 1].astype(np.int16) - frames[i]).mean()
                  for i in range(len(frames) - 1)])
    return [0] + [int(i) + 1 for i in np.where(d > thr)[0]]


def classify(pix_bgr):
    """Devuelve conteos [verde, amarillo, rojo].

    El video está muy comprimido (croma 4:2:0, 368 px): la luminancia conserva
    bordes nítidos pero el color se corre. Por eso:
      - amarillo se distingue por luminancia (Y alta, ~215; rojo y verde ~70);
      - rojo vs. verde se distingue por Cr (rojo ~225, verde ~85);
      - los píxeles muy oscuros (líneas de borde) se ignoran.
    """
    ycc = cv2.cvtColor(pix_bgr.reshape(-1, 1, 3), cv2.COLOR_BGR2YCrCb).reshape(-1, 3).astype(int)
    y, cr = ycc[:, 0], ycc[:, 1]
    yel = y > 140
    dark = (~yel) & (y > 38)
    red = dark & (cr > 150)
    grn = dark & (cr <= 150)
    return np.array([grn.sum(), yel.sum(), red.sum()])


# ---------------------------------------------------------------- audio
def audio_offset(video, audio):
    """Segundos que hay que SUMAR a la posición del MP3 para obtener el tiempo del video."""
    sr = 8000
    def pcm(src):
        out = subprocess.run(["ffmpeg", "-v", "error", "-i", src, "-ac", "1", "-ar", str(sr),
                              "-f", "f32le", "-"], capture_output=True, check=True).stdout
        return np.frombuffer(out, np.float32)
    a, b = pcm(video), pcm(audio)
    # envolvente de energía a 100 Hz para robustez
    def env(x):
        hop = sr // 100
        n = len(x) // hop
        e = np.sqrt((x[:n * hop].reshape(n, hop) ** 2).mean(1))
        return (e - e.mean()) / (e.std() + 1e-9)
    ea, eb = env(a), env(b)
    n = len(ea) + len(eb)
    c = np.fft.irfft(np.fft.rfft(ea, n) * np.conj(np.fft.rfft(eb, n)), n)
    lag = int(np.argmax(c))
    if lag > n // 2:
        lag -= n
    peak = float(c.max() / min(len(ea), len(eb)))
    return lag / 100.0, peak, len(a) / sr, len(b) / sr


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--video", required=True)
    ap.add_argument("--geojson", required=True)
    ap.add_argument("--audio", help="MP3 que usará la web (para calcular el desfase)")
    ap.add_argument("--out", default="data/timeline.json")
    ap.add_argument("--report", default="data/timeline_report.json")
    ap.add_argument("--min-conf", type=float, default=0.6)
    ap.add_argument("--min-px", type=int, default=6)
    ap.add_argument("--cluster-thr", type=float, default=0.15)
    a = ap.parse_args()

    feats = load_geo(a.geojson)
    frames, fps = read_frames(a.video)
    n_frames, h, w = frames.shape[:3]
    print(f"{len(feats)} municipios, {n_frames} fotogramas a {fps} fps")

    proj, p, reg = register(feats, frames)
    print("registro:", reg)

    cf = change_frames(frames)
    bounds = cf + [n_frames]
    print(f"{len(cf)} estados")

    # máscaras por municipio (interior erosionado; si queda vacío, máscara completa)
    S = 4
    kern = np.ones((3, 3), np.uint8)
    masks = []
    for i in range(len(feats)):
        big = fill(feats, proj, p, (w, h), S, idx=i)
        full = cv2.resize(big.astype(np.float32), (w, h), interpolation=cv2.INTER_AREA)
        inner = (cv2.erode((full > 0.98).astype(np.uint8), kern) > 0)
        if inner.sum() < 3:
            inner = full > 0.98
        if inner.sum() < 2:
            inner = full > 0.5
        if inner.sum() < 1:  # municipio sub-píxel: tomar el píxel de mayor cobertura
            inner = np.zeros_like(full, bool)
            inner[np.unravel_index(np.argmax(full), full.shape)] = True
        masks.append(np.where(inner))

    states = np.zeros((len(cf), len(feats)), np.int8)
    conf = np.zeros((len(cf), len(feats)), np.float32)
    for k in range(len(cf)):
        s, e = bounds[k], bounds[k + 1]
        lo, hi = s + max(1, (e - s) // 4), max(s + 2, e - 1)
        sample = frames[lo:hi] if hi > lo else frames[s:e]
        for i, (yy, xx) in enumerate(masks):
            cnt = classify(sample[:, yy, xx].reshape(-1, 3))
            tot = cnt.sum()
            states[k, i] = int(np.argmax(cnt)) if tot else -1
            conf[k, i] = cnt.max() / tot if tot else 0.0

    # rellenar estados sin color (heredar el anterior)
    for i in range(len(feats)):
        for k in range(len(cf)):
            if states[k, i] < 0:
                states[k, i] = states[k - 1, i] if k else 0

    # ---- consenso: el video recorre un conjunto finito de "mapas" que se repiten.
    # Agrupamos estados casi idénticos (distancia de Hamming < umbral) y, en cada
    # grupo, decidimos el color de cada municipio por voto mayoritario ponderado
    # por la confianza. Esto elimina el ruido de compresión del video.
    reps, label = [], np.zeros(len(cf), int)
    for k in range(len(cf)):
        best, bd = -1, 1.0
        for j, r in enumerate(reps):
            d = float((states[r] != states[k]).mean())
            if d < bd:
                best, bd = j, d
        if bd < a.cluster_thr:
            label[k] = best
        else:
            label[k] = len(reps)
            reps.append(k)
    raw_states = states.copy()
    agree = np.ones(len(feats))
    if len(reps) < len(cf):
        votes = np.zeros((len(reps), len(feats), 3))
        for k in range(len(cf)):
            votes[label[k], np.arange(len(feats)), raw_states[k]] += 0.5 + conf[k]
        cons = votes.argmax(-1)
        states = cons[label].astype(np.int8)
        agree = (raw_states == states).mean(0)
    print(f"{len(reps)} mapas distintos; acuerdo medio entre repeticiones {agree.mean():.3f}")

    # desfase de audio
    offset, peak, vdur, adur = 0.0, None, n_frames / fps, None
    if a.audio:
        offset, peak, vdur, adur = audio_offset(a.video, a.audio)
        print(f"desfase audio: video = mp3 + {offset:.2f}s (pico {peak:.2f})")

    # tiempos de cada estado en reloj del MP3
    times = [round(f / fps - offset, 3) for f in cf]

    ids = [str(f["props"]["codigo_mun"]) for f in feats]
    # codificación compacta: un string por estado, un carácter por municipio (orden de "ids")
    # cada mapa distinto se guarda una sola vez; "seq" indica qué mapa toca en cada paso
    mapas = ["".join(COLORS[c] for c in states[reps[j]]) for j in range(len(reps))]
    out = {
        "version": 1,
        "fuente": "Extraído de 1000429871.mp4 con scripts/extract_timeline.py",
        "fps_video": fps,
        "duracion_video": round(n_frames / fps, 3),
        "duracion_audio": round(adur, 3) if adur else None,
        "desfase_audio": round(offset, 3),
        "colores": {"v": "verde", "a": "amarillo", "r": "rojo"},
        "ids": ids,
        "t": times,
        "seq": label.tolist(),
        "mapas": mapas,
    }
    os.makedirs(os.path.dirname(a.out) or ".", exist_ok=True)
    json.dump(out, open(a.out, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))

    # informe de calidad
    npx = np.array([len(m[0]) for m in masks])
    mconf = conf.mean(0)
    dudosos = []
    for i, f in enumerate(feats):
        if npx[i] < a.min_px or mconf[i] < a.min_conf or agree[i] < 0.8:
            dudosos.append({"codigo_mun": f["props"]["codigo_mun"], "municipio": f["props"]["municipio"],
                            "departamento": f["props"]["departamento"],
                            "pixeles_en_video": int(npx[i]), "confianza_media": round(float(mconf[i]), 3),
                            "acuerdo_repeticiones": round(float(agree[i]), 3)})
    dudosos.sort(key=lambda d: (d["acuerdo_repeticiones"], d["confianza_media"]))
    rep = {"registro": reg, "estados": len(cf), "fps": fps,
           "intervalo_mediano_s": float(np.median(np.diff(cf)) / fps),
           "confianza_global": round(float(conf.mean()), 4),
           "audio": {"desfase_s": offset, "pico_correlacion": peak, "dur_video": vdur, "dur_mp3": adur},
           "mapas_distintos": len(reps),
           "secuencia_mapas": label.tolist(),
           "acuerdo_medio_repeticiones": round(float(agree.mean()), 4),
           "criterio_dudoso": f"pixeles < {a.min_px}, confianza media < {a.min_conf} o acuerdo entre repeticiones < 0.8",
           "municipios_dudosos": dudosos}
    json.dump(rep, open(a.report, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"confianza global {rep['confianza_global']}, dudosos: {len(dudosos)}")


if __name__ == "__main__":
    main()
