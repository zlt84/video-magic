#!/usr/bin/env python3
"""
s17 + s18 (szürkületi színezéssel, a szenteste totálokhoz illesztve): a monitor üvege NEM sötétül el, olyan marad, mint a valódi fotón.
A „felébredést” csak a LED mutatja: s17-ben elkezd villogni (készenlét), s18-ban még villog,
aztán folyamatosan ég, és egy rövid, halk degauss-villanás fut át az üvegen.

Alap: a világos állóképből készült Kling-videó (szél, ág, fények). s17 ennek a kivágása.

python3 tools/s17_s18_nappali.py <kling_vilagos.mp4> <reteg_s17_led.png> <reteg_s18_led.png> <ki_s17.mp4> <ki_s18.mp4>
"""
import subprocess
import sys

import os

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from szurkulat import dusk  # noqa: E402

W, H, FPS = 1920, 1080, 24
QUAD = np.int32([(557, 286), (1307, 179), (1386, 721), (643, 857)])
# s17 = az s18 kép kivágása (1344×768-as koordinátákból átszámolva 1920×1080-ra)
S17 = (322.6 / 1344 * W, 337.9 / 768 * H, 752.6 / 1344 * W)  # x0, y0, szélesség

BLINK_START_S17 = 1.25  # s17-ben itt kezd villogni
BLINK_PERIOD = 0.8      # készenléti villogás periódusa
STEADY_S18 = 2.4        # s18-ban innen ég folyamatosan
DEGAUSS_S18 = 2.5       # rövid villanás az üvegen


def read_all(p):
    c = cv2.VideoCapture(p)
    out = []
    while True:
        ok, f = c.read()
        if not ok:
            break
        out.append(cv2.resize(f, (W, H), interpolation=cv2.INTER_AREA) if f.shape[:2] != (H, W) else f)
    return out


def blink(t):
    """Villogás: puha fel- és lefutás, nem digitális kapcsolás."""
    ph = (t % BLINK_PERIOD) / BLINK_PERIOD
    on = 1.0 if ph < 0.5 else 0.0
    edge = min(ph, abs(ph - 0.5), 1 - ph) * BLINK_PERIOD
    return on if edge > 0.04 else 0.5


def writer(path):
    return subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", path],
        stdin=subprocess.PIPE,
    )


def main():
    base_p, l17_p, l18_p, o17, o18 = sys.argv[1:6]
    base = read_all(base_p)
    L17 = cv2.imread(l17_p).astype(np.float32)
    # a régi LED-réteg kicsit lejjebb esik a kivágásban: ráigazítjuk a LED pöttyére
    L17 = cv2.warpAffine(L17, np.float32([[1, 0, 1], [0, 1, -13]]), (W, H))
    L18 = cv2.imread(l18_p).astype(np.float32)

    # --- s17: kivágás + villogó LED ---
    x0, y0, w = S17
    h = w * H / W
    M = np.float32([[W / w, 0, -x0 * W / w], [0, H / h, -y0 * H / h]])
    enc = writer(o17)
    for i in range(int(4 * FPS)):
        t = i / FPS
        f = dusk(cv2.warpAffine(base[i % len(base)], M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE))
        l = blink(t - BLINK_START_S17) if t >= BLINK_START_S17 else 0.0
        enc.stdin.write(np.clip(f + L17 * l, 0, 255).astype(np.uint8).tobytes())
    enc.stdin.close()
    enc.wait()

    # --- s18: villogás folytatódik, majd folyamatos fény + degauss ---
    qm = np.zeros((H, W), np.uint8)
    cv2.fillPoly(qm, [QUAD], 255)
    qm = cv2.GaussianBlur(qm, (0, 0), 6).astype(np.float32)[..., None] / 255.0
    t17_end = 4.0 - BLINK_START_S17
    enc = writer(o18)
    for i in range(int(5 * FPS)):
        t = i / FPS
        l = blink(t17_end + t) if t < STEADY_S18 else 1.0
        f = dusk(base[i % len(base)])
        # degauss: rövid, halk fényesedés az üvegen, enyhe hullámzással
        d = t - DEGAUSS_S18
        if 0 <= d < 0.6:
            a = 0.22 * np.exp(-d * 7) * (1 + 0.3 * np.sin(d * 60))
            f = f + qm * (f * a + 18 * a)
        enc.stdin.write(np.clip(f + L18 * l, 0, 255).astype(np.uint8).tobytes())
    enc.stdin.close()
    enc.wait()


if __name__ == "__main__":
    main()
