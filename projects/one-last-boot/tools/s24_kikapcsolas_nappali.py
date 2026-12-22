#!/usr/bin/env python3
"""
s24 – a varázslat elmúlik: vissza a sínek mellé (szürkületi színezés), a megmaradt üvegen még dereng a boot-kép,
aztán egyszerűen elhalványul, és a LED is kialszik. (A cső törött, ezért nincs klasszikus kikapcsolási effekt.)
Semmi nem sötétül el: a fény „screen” keveréssel kerül az üvegre, az ág (széllel mozgó maszk) és a kitört lyuk elöl/üresen marad.

python3 tools/s24_kikapcsolas_nappali.py <kling_vilagos.mp4> <reteg_s18_led.png> <boot.mp4> <vilagos_allokep.png> <kimenet.mp4>
"""
import os
import subprocess
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ag_matte import TwigTracker  # noqa: E402
from s18b_emlekek_a_kepernyon import FULL, QUAD, crt_light, hole_mask, read_all  # noqa: E402
from szurkulat import dusk  # noqa: E402

W, H, FPS = 1920, 1080, 24
DUR = 4.0
FADE_FROM = 0.5  # innen halványul el a boot-kép
FADE_LEN = 2.2


def smooth(x):
    x = min(1.0, max(0.0, x))
    return x * x * (3 - 2 * x)


def main():
    base_p, led_p, boot_p, still_p, out_p = sys.argv[1:6]
    base = read_all(base_p, (W, H))
    seg = base[len(base) // 2 :]
    frames = seg + seg[::-1]
    L = cv2.imread(led_p).astype(np.float32)
    still = cv2.resize(cv2.imread(still_p), (W, H))
    tracker = TwigTracker(frames[0], still_p)
    hole = hole_mask(still)
    boot = read_all(boot_p)
    last = cv2.resize(boot[-1], (W, H))  # utolsó állapot: a boot-kép halványan
    Hq = cv2.getPerspectiveTransform(FULL, QUAD)
    white = np.full((H, W), 255, np.uint8)
    qm = cv2.warpPerspective(white, Hq, (W, H)).astype(np.float32) / 255.0

    enc = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", out_p],
        stdin=subprocess.PIPE,
    )
    for i in range(int(DUR * FPS)):
        t = i / FPS
        b = frames[i % len(frames)]
        tm, _ = tracker.at(b)
        # a boot-kép egyszerűen elhalványul (a cső törött – nincs klasszikus kikapcsolási effekt)
        op = 1 - smooth((t - FADE_FROM) / FADE_LEN)
        content = (crt_light(last, 1.0) * 0.8 + 20) * op
        cw = cv2.warpPerspective(np.clip(content, 0, 255).astype(np.uint8), Hq, (W, H), flags=cv2.INTER_LINEAR).astype(np.float32)
        a = (qm * (1 - hole) * (1 - tm))[..., None]
        bf = dusk(b)
        out = 255 - (255 - bf) * (255 - cw * a) / 255.0
        out = out + L * (1 - smooth((t - FADE_FROM - FADE_LEN * 0.6) / 0.5))
        enc.stdin.write(np.clip(out, 0, 255).astype(np.uint8).tobytes())
    enc.stdin.close()
    enc.wait()


if __name__ == "__main__":
    main()
