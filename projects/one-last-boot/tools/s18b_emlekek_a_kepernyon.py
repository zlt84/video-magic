#!/usr/bin/env python3
"""
s28 – "Emlékek a képernyőn" (v3)
A monitor üvege nappali marad (nincs elsötétítés). A bootolás (memóriateszt) fényként jelenik meg a
megmaradt üvegen – az Energy Star logó és a szövegek látszanak, a kitört lyukban viszont semmi.
Ezután a kamera belenagyít a képernyőbe, és nagyítás közben – nem a képernyőn, hanem az egész képen –
lassan, halványan, pislákolva felvillan az első emlék (karácsony), majd kitisztul az s19 első képkockájára.

python3 tools/s18b_emlekek_a_kepernyon.py <s18.mp4> <boot.mp4> <s19.mp4> <kimenet.mp4> <s18_vilagos_allokep.png>
"""
import os
import subprocess
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ag_matte import TwigTracker  # noqa: E402

W, H, FPS = 1920, 1080, 24
DUR = 7.0
N = int(DUR * FPS)
QUAD = np.float32([(557, 286), (1307, 179), (1386, 721), (643, 857)])
FULL = np.float32([(0, 0), (W, 0), (W, H), (0, H)])


def read_all(path, size=None):
    cap = cv2.VideoCapture(path)
    out = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        if size is not None and (f.shape[1], f.shape[0]) != size:
            f = cv2.resize(f, size, interpolation=cv2.INTER_AREA)
        out.append(f)
    return out


def smooth(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def ramp(t, a, b):
    return smooth((t - a) / (b - a)) if b > a else float(t >= a)


def hole_mask(still):
    """A kitört lyuk: sötét, barnás (avar látszik) összefüggő terület a képernyőn belül."""
    q = np.zeros((H, W), np.uint8)
    cv2.fillPoly(q, [QUAD.astype(np.int32)], 255)
    lum = cv2.cvtColor(still, cv2.COLOR_BGR2GRAY).astype(np.float32)
    rb = still[..., 2].astype(np.float32) - still[..., 0].astype(np.float32)
    m = ((lum < 75) & (rb > -8) & (q > 0)).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((15, 15), np.uint8))
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((7, 7), np.uint8))
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m, 8)
    keep = np.zeros(n, bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] > 3000
    m = keep[lab].astype(np.uint8) * 255
    m = cv2.dilate(m, np.ones((9, 9), np.uint8))
    return cv2.GaussianBlur(m, (0, 0), 4).astype(np.float32) / 255.0


def crt_light(img, flicker):
    """A boot-képből fény: scanline, ragyogás, enyhén kékes foszfor."""
    f = img.astype(np.float32)
    rows = np.ones((img.shape[0], 1, 1), np.float32)
    rows[1::3] = 0.55
    rows[2::3] = 0.82
    f *= rows
    f += cv2.GaussianBlur(img, (0, 0), 5).astype(np.float32) * 0.45
    f[..., 0] *= 1.05
    return np.clip(f * flicker, 0, 255)


def memory_look(img):
    """Halvány emlék: lágy ragyogás, kicsit fakó, szélein sötétedő."""
    f = img.astype(np.float32)
    glow = cv2.GaussianBlur(img, (0, 0), 18).astype(np.float32)
    f = f * 0.75 + glow * 0.45
    gray = f.mean(2, keepdims=True)
    f = f * 0.8 + gray * 0.2
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    v = 1 - 0.55 * (((xx - W / 2) / (W / 2)) ** 2 + ((yy - H / 2) / (H / 2)) ** 2)
    return np.clip(f * np.clip(v, 0.3, 1)[..., None], 0, 255)


def main():
    s18_path, boot_path, s19_path, out_path, still_path = sys.argv[1:6]
    base = read_all(s18_path, (W, H))
    still = cv2.resize(cv2.imread(still_path), (W, H))
    tracker = TwigTracker(base[0], still_path)
    hole = hole_mask(still)
    # az s18 utolsó képkockájától folytatjuk (visszafelé, majd újra előre) – a vágásnál nem ugrik semmi
    idx = list(range(len(base) // 2, len(base)))
    order = idx[::-1] + idx[1:-1]
    boot = read_all(boot_path)
    mem0 = read_all(s19_path, (W, H))[0]
    mem_soft = memory_look(mem0)
    rng = np.random.default_rng(7)
    white = np.full((H, W), 255, np.uint8)

    enc = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", out_path],
        stdin=subprocess.PIPE,
    )
    Hq = cv2.getPerspectiveTransform(FULL, QUAD)
    for i in range(N):
        t = i / FPS
        b = base[order[i % len(order)]]
        tm, _ = tracker.at(b)

        boot_on = ramp(t, 0.3, 1.2)
        flick = 0.75 + 0.25 * rng.random() if (t < 2.0 and rng.random() < 0.3) else 1.0
        bf = cv2.resize(boot[min(len(boot) - 1, int(t * FPS))], (W, H), interpolation=cv2.INTER_LINEAR)
        light = crt_light(bf, flick)

        p = ramp(t, 3.0, 6.4)  # belenagyítás
        src = (1 - p) * FULL + p * QUAD
        Ht = cv2.getPerspectiveTransform(src.astype(np.float32), FULL)
        Hm = Ht @ Hq
        bw_ = cv2.warpPerspective(b, Ht, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE).astype(np.float32)
        lw = cv2.warpPerspective(light.astype(np.uint8), Hm, (W, H), flags=cv2.INTER_CUBIC).astype(np.float32)
        qm = cv2.warpPerspective(white, Hm, (W, H), flags=cv2.INTER_LINEAR).astype(np.float32) / 255.0
        holew = cv2.warpPerspective(hole, Ht, (W, H), flags=cv2.INTER_LINEAR)
        twigw = cv2.warpPerspective(tm, Ht, (W, H), flags=cv2.INTER_LINEAR)
        a = (qm * (1 - holew) * (1 - twigw) * boot_on)[..., None]
        # fény az üvegre: „screen” keverés – a fekete háttér nem sötétít, csak a betűk/logó világítanak
        lit = 255 - (255 - bw_) * (255 - lw * a) / 255.0

        # emlék: nagyítás közben az egész képen, halványan, pislákolva villan fel
        m = ramp(t, 3.8, 6.3)
        if m > 0:
            puls = 0.82 + 0.18 * np.sin(t * 9.0) * (1 - m)
            mm = m * 0.85 * puls
            lit = lit * (1 - mm) + mem_soft * mm
        fin = ramp(t, 6.2, 6.95)
        out = lit * (1 - fin) + mem0.astype(np.float32) * fin
        enc.stdin.write(np.clip(out, 0, 255).astype(np.uint8).tobytes())
    enc.stdin.close()
    enc.wait()


if __name__ == "__main__":
    main()
