#!/usr/bin/env python3
"""
s18 újraépítése úgy, hogy a mozgó ág ne „csússzon el” a képcső fénye előtt.

A régi változatban a derengés-réteg (világos − sötét állókép) az állókép ágát fix helyen tartalmazta
(sötét sávként), miközben a Kling-háttérben az ág a széllel mozog → kettős / álló ág.
Most:
  1) a derengés-rétegből kiretusáljuk az állókép ágát (inpaint),
  2) képkockánként a háttér aktuális ágát maszkoljuk, és ott nem világít a réteg (az ág a fény előtt van),
  3) az időzítést (villanások, felfutás, vibrálás) a régi kész videóból mérjük vissza, hogy minden más ugyanaz maradjon.

python3 tools/s18_bemelegszik_ag_javitas.py <kling_alap.mp4> <regi_kesz.mp4> <reteg_derenges.png> <reteg_led.png> <vilagos_allokep.png> <kimenet.mp4>
"""
import subprocess
import sys

import os

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ag_matte import TwigTracker  # noqa: E402

W, H = 1920, 1080
QUAD = np.int32([(557, 286), (1307, 179), (1386, 721), (643, 857)])


def read_all(p):
    c = cv2.VideoCapture(p)
    out = []
    while True:
        ok, f = c.read()
        if not ok:
            break
        if f.shape[:2] != (H, W):
            f = cv2.resize(f, (W, H), interpolation=cv2.INTER_AREA)
        out.append(f)
    return out


def branch_mask(img, quad_mask, thr=4.0, soft=10.0):
    """Barnás ág/avar maszk (R > B) a képernyő területén."""
    rb = img[..., 2].astype(np.float32) - img[..., 0].astype(np.float32)
    m = np.clip((rb - thr) / soft, 0, 1) * quad_mask
    return cv2.GaussianBlur(m, (0, 0), 1.2)


def main():
    base_p, old_p, glow_p, led_p, still_p, out_p = sys.argv[1:7]
    base = read_all(base_p)
    old = read_all(old_p)
    G = cv2.imread(glow_p).astype(np.float32)
    L = cv2.imread(led_p).astype(np.float32)
    still = cv2.imread(still_p)
    still = cv2.resize(still, (W, H)) if still.shape[:2] != (H, W) else still

    qm = np.zeros((H, W), np.uint8)
    cv2.fillPoly(qm, [QUAD], 255)
    qmf = cv2.GaussianBlur(qm, (0, 0), 3).astype(np.float32) / 255.0

    # 1) állókép ágának kiretusálása a derengés-rétegből
    sm = (branch_mask(still, qmf, thr=3, soft=6) > 0.25).astype(np.uint8) * 255
    sm = cv2.dilate(sm, np.ones((5, 5), np.uint8), iterations=2)
    G_clean = cv2.inpaint(np.clip(G, 0, 255).astype(np.uint8), sm, 7, cv2.INPAINT_TELEA).astype(np.float32)

    # 3) időzítés visszamérése: régi − alap ≈ g·G + l·L
    gsel = (G.sum(2) > 30)
    lsel = (L.sum(2) > 30)
    n = min(len(base), len(old))
    gs, ls = [], []
    for i in range(n):
        d = old[i].astype(np.float32) - base[i].astype(np.float32)
        g = float((d[gsel] * G[gsel]).sum() / max(1e-6, (G[gsel] ** 2).sum()))
        l = float((d[lsel] * L[lsel]).sum() / max(1e-6, (L[lsel] ** 2).sum()))
        gs.append(max(0.0, g))
        ls.append(max(0.0, l))
    print("g:", " ".join(f"{x:.2f}" for x in gs))
    print("l:", " ".join(f"{x:.2f}" for x in ls))

    enc = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", "24", "-i", "-",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", out_p],
        stdin=subprocess.PIPE,
    )
    tracker = TwigTracker(base[0], still_p)
    for i in range(n):
        b = base[i]
        tm, trgb = tracker.at(b)  # 2) az aktuális (széllel mozgó) ág a fény előtt, nappali színével
        bm = tm[..., None]
        lit = b.astype(np.float32) + G_clean * gs[i] + L * ls[i]
        out = lit * (1 - bm) + trgb.astype(np.float32) * bm
        enc.stdin.write(np.clip(out, 0, 255).astype(np.uint8).tobytes())
    enc.stdin.close()
    enc.wait()


if __name__ == "__main__":
    main()
