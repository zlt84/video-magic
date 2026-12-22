#!/usr/bin/env python3
"""
Életjel a föld alól: a földbe süllyedt gépház (s27 felvétele) előlapján felgyúl a zöld tápfény,
és pislákolni kezd a sárga merevlemez-LED – miközben a kamera lassan közelít a bekapcsológombhoz.

python3 tools/gephaz_eletjel.py <s27.mp4> <kimenet.mp4> [hossz_mp]
"""
import subprocess
import sys

import os

import cv2
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from szurkulat import dusk  # noqa: E402

W, H, FPS = 1920, 1080, 24
# 960 széles előnézeten mért pontok ×2 (1920×1080-ra méretezett képen)
BUTTON = (880, 590)
LED_PWR = (862, 535)  # a gomb fölött, tiszta panelrészen (nem ágon)
LED_HDD = (912, 535)


def read_all(p):
    c = cv2.VideoCapture(p)
    out = []
    while True:
        ok, f = c.read()
        if not ok:
            break
        out.append(cv2.resize(f, (W, H), interpolation=cv2.INTER_AREA))
    return out


def led(img, center, color_bgr, level, size=5):
    if level <= 0.01:
        return img
    layer = np.zeros_like(img, dtype=np.float32)
    cv2.circle(layer, center, size, color_bgr, -1, lineType=cv2.LINE_AA)
    core = layer * level
    glow = cv2.GaussianBlur(layer, (0, 0), size * 3.5) * (2.2 * level)
    halo = cv2.GaussianBlur(layer, (0, 0), size * 10) * (0.9 * level)
    return img + core + glow + halo


def main():
    src, out = sys.argv[1:3]
    dur = float(sys.argv[3]) if len(sys.argv) > 3 else 3.0
    fr = read_all(src)
    n = int(dur * FPS)
    rng = np.random.default_rng(3)
    hdd = np.zeros(n)
    t_on = int(0.9 * FPS)
    i = t_on
    while i < n:  # merevlemez: rövid, szabálytalan villanások
        L = int(rng.integers(1, 4))
        hdd[i : i + L] = rng.uniform(0.6, 1.0)
        i += L + int(rng.integers(1, 6))
    enc = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", out],
        stdin=subprocess.PIPE,
    )
    for k in range(n):
        t = k / FPS
        f = dusk(fr[k % len(fr)])
        p = min(1.0, max(0.0, (t - 0.45) / 0.15))
        pwr = p * (0.9 + 0.1 * np.sin(t * 3))  # tápfény: felgyúl, enyhén lüktet
        f = led(f, LED_PWR, (60, 255, 90), pwr * 0.9)
        f = led(f, LED_HDD, (40, 170, 255), hdd[k] * 0.8, size=4)
        # lassú közelítés a gombhoz
        z = 1.0 + 0.18 * (t / dur) ** 1.2
        M = cv2.getRotationMatrix2D(BUTTON, 0, z)
        M[0, 2] += (W / 2 - BUTTON[0]) * 0.25 * (t / dur)
        M[1, 2] += (H / 2 - BUTTON[1]) * 0.25 * (t / dur)
        f = cv2.warpAffine(np.clip(f, 0, 255).astype(np.uint8), M, (W, H), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
        enc.stdin.write(f.tobytes())
    enc.stdin.close()
    enc.wait()


if __name__ == "__main__":
    main()
