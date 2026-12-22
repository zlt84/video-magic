#!/usr/bin/env python3
"""
Egységes emlék-képi világ minden visszaemlékezésre:
meleg, aranyló-borostyán tónus, enyhe lágy fókusz, finom fényudvar a világos részek körül,
lágyabb kontraszt, kissé világosított árnyékok, visszafogott vignetta.
Nem szépia, nem VHS: az arcok, részletek, bőrtónusok és a kompozíció megmaradnak.

python3 tools/emlek_szinezes.py <be.mp4> <ki.mp4>
"""
import subprocess
import sys

import cv2
import numpy as np

# hangolható erősségek
SOFT = 0.30        # lágy fókusz keverési aránya
SOFT_SIGMA = 2.0
GLOW = 0.42        # fényudvar erőssége
GLOW_SIGMA = 24
GLOW_FROM = 0.58   # ettől a fényességtől kap fényudvart
LIFT = 0.055       # árnyékok világosítása
CONTRAST = 0.90    # 1 = eredeti
WARM = (1.10, 0.985, 0.83)       # R, G, B szorzó (borostyán)
WARM_SHADOW = (0.035, 0.012, 0.0)  # meleg árnyalat az árnyékokba
SAT = 1.03
VIGNETTE = 0.22


def grade_frame(img, vig):
    f = img.astype(np.float32) / 255.0
    soft = cv2.GaussianBlur(f, (0, 0), SOFT_SIGMA)
    f = f * (1 - SOFT) + soft * SOFT
    lum = f.mean(2, keepdims=True)
    hi = np.clip((lum - GLOW_FROM) / (1 - GLOW_FROM), 0, 1) * f
    glow = cv2.GaussianBlur(hi, (0, 0), GLOW_SIGMA) * GLOW
    f = 1 - (1 - f) * (1 - glow)                      # screen
    f = (f - 0.5) * CONTRAST + 0.5                    # lágyabb kontraszt
    f = LIFT + f * (1 - LIFT)                          # világosabb árnyékok
    f = f[..., ::-1] * np.float32(WARM)               # RGB sorrendben szorzunk
    shadow = np.clip(1 - f.mean(2, keepdims=True) * 1.6, 0, 1)
    f = f + shadow * np.float32(WARM_SHADOW)
    g = f.mean(2, keepdims=True)
    f = g + (f - g) * SAT
    f = f[..., ::-1] * vig
    return np.clip(f * 255, 0, 255).astype(np.uint8)


def main():
    src, dst = sys.argv[1:3]
    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height,r_frame_rate",
                            "-of", "csv=p=0", src], capture_output=True, text=True, check=True).stdout.strip().split(",")
    w, h = int(probe[0]), int(probe[1])
    fps = probe[2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    r2 = ((xx - w / 2) / (w / 2)) ** 2 + ((yy - h / 2) / (h / 2)) ** 2
    vig = (1 - VIGNETTE * np.clip(r2 - 0.25, 0, None) / 1.75)[..., None].astype(np.float32)
    dec = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-i", src, "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], stdout=subprocess.PIPE)
    enc = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{w}x{h}", "-r", fps, "-i", "-",
                            "-i", src, "-map", "0:v", "-map", "1:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "16",
                            "-pix_fmt", "yuv420p", "-c:a", "copy", dst], stdin=subprocess.PIPE)
    size = w * h * 3
    while True:
        buf = dec.stdout.read(size)
        if len(buf) < size:
            break
        enc.stdin.write(grade_frame(np.frombuffer(buf, np.uint8).reshape(h, w, 3), vig).tobytes())
    enc.stdin.close()
    enc.wait()
    dec.wait()


if __name__ == "__main__":
    main()
