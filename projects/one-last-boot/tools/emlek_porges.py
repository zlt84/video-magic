#!/usr/bin/env python3
"""
Emlék-pörgés: gyors, CRT-zavarral (statikus zaj, gördülő kép, RGB-csúszás) elválasztott játékklip-sorozat
az emlékjelenetek közé. A klipek a saját hangjukkal szólnak (halkítva), a zavaroknál sistergés.

python3 tools/emlek_porges.py <kimenet.mp4> <glitch_mp> <klip:kezdés:hossz[:fit]> [...]   (:fit = 4:3 teljes kép, belenagyítás nélkül)
A kimenet hossza: összes klip + (klipek száma + 1) × glitch.
"""
import os
import subprocess
import sys
import tempfile

import cv2
import numpy as np

W, H, FPS = 1920, 1080, 24


def fill(frame):
    """4:3 → 16:9 kitöltés: szélességre méretez, felül-alul vág (belül vagyunk a képernyőben)."""
    h, w = frame.shape[:2]
    s = W / w
    f = cv2.resize(frame, (W, int(round(h * s))), interpolation=cv2.INTER_CUBIC)
    y0 = (f.shape[0] - H) // 2
    return f[y0 : y0 + H]


def fit(frame):
    """4:3 teljes kép, belenagyítás nélkül: magasságra méretez, oldalt fekete (mint a monitoron)."""
    h, w = frame.shape[:2]
    nw = int(round(w * H / h))
    f = cv2.resize(frame, (nw, H), interpolation=cv2.INTER_CUBIC)
    out = np.zeros((H, W, 3), np.uint8)
    x0 = (W - nw) // 2
    out[:, x0 : x0 + nw] = f
    return out


def frames_of(path, ss, dur, mode="fill"):
    """Pontos képkockák ffmpeg-gel (ugyanaz a -ss/-t, mint a hangnál, így a hang és a kép szinkronban marad)."""
    n = int(round(dur * FPS))
    probe = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                            "-of", "csv=p=0", path], capture_output=True, text=True, check=True).stdout.strip().split(",")
    w, h = int(probe[0]), int(probe[1])
    raw = subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{ss}", "-i", path, "-t", f"{n / FPS:.4f}",
                          "-vf", f"fps={FPS}", "-f", "rawvideo", "-pix_fmt", "bgr24", "-"], capture_output=True, check=True).stdout
    size = w * h * 3
    conv = fit if mode == "fit" else fill
    out = [conv(np.frombuffer(raw[i * size:(i + 1) * size], np.uint8).reshape(h, w, 3)) for i in range(len(raw) // size)][:n]
    while len(out) < n:
        out.append(out[-1].copy())
    return out


def glitch(prev, nxt, n, rng):
    """n képkocka zavar: prev → nxt, közepén szinte csak zaj."""
    res = []
    for i in range(n):
        u = (i + 0.5) / n
        src = prev if u < 0.5 else nxt
        amt = 1 - abs(u - 0.5) * 2  # 0 → 1 → 0
        f = src.copy()
        # gördülés
        roll = int(rng.integers(-H // 3, H // 3) * amt)
        f = np.roll(f, roll, axis=0)
        # vízszintes sávos elcsúszás
        for _ in range(int(6 * amt) + 1):
            y = int(rng.integers(0, H - 40))
            hh = int(rng.integers(8, 60))
            f[y : y + hh] = np.roll(f[y : y + hh], int(rng.integers(-120, 120) * amt), axis=1)
        # RGB-csúszás
        sh = int(14 * amt) + 1
        b, g, r = cv2.split(f)
        f = cv2.merge([np.roll(b, -sh, axis=1), g, np.roll(r, sh, axis=1)])
        # statikus zaj
        noise = rng.integers(0, 255, (H // 4, W // 4), dtype=np.uint8)
        noise = cv2.resize(noise, (W, H), interpolation=cv2.INTER_NEAREST)
        noise = cv2.cvtColor(noise, cv2.COLOR_GRAY2BGR)
        a = 0.15 + 0.7 * amt
        f = cv2.addWeighted(f, 1 - a, noise, a, 0)
        # scanline + villanás
        f[1::2] = (f[1::2] * 0.7).astype(np.uint8)
        if amt > 0.8 and rng.random() < 0.5:
            f = cv2.convertScaleAbs(f, alpha=1.4, beta=25)
        res.append(f)
    return res


def mode_switch(prev, nxt, n, rng):
    """CRT-monitoros üzemmódváltás (nem TV-zaj): a kép elveszti a vízszintes szinkront (ferdén szétcsúszó sorok,
    színes rojtok), összehúzódik és elsötétül, majd az új kép egy degauss-szerű remegéssel és színfoltokkal ugrik be."""
    res = []
    yy = np.arange(H, dtype=np.float32)
    xx = np.arange(W, dtype=np.float32)
    for i in range(n):
        u = (i + 0.5) / n
        if u < 0.45:  # szinkronvesztés + összehúzódás
            a = u / 0.45
            f = prev.astype(np.float32)
            shift = (yy * (0.35 * a) + 40 * a * np.sin(yy / 23.0 + i)).astype(np.int32)
            idx = (xx[None, :].astype(np.int32) + shift[:, None]) % W
            f = f[np.arange(H)[:, None], idx]
            b, g, r = cv2.split(f)
            sh = int(10 * a) + 1
            f = cv2.merge([np.roll(b, -sh, 1), g, np.roll(r, sh, 1)])
            sx = 1 - 0.08 * a
            M = np.float32([[sx, 0, W * (1 - sx) / 2], [0, 1, 0]])
            f = cv2.warpAffine(f, M, (W, H)) * (1 - 0.85 * a)
        elif u < 0.6:  # rövid fekete (relé kattan)
            f = np.zeros((H, W, 3), np.float32)
        else:  # új kép degauss-remegéssel
            a = 1 - (u - 0.6) / 0.4  # 1 → 0
            f = nxt.astype(np.float32)
            wob = (14 * a * np.sin(yy / 9.0 + i * 2.1)).astype(np.float32)
            mapx = (xx[None, :] + wob[:, None]).astype(np.float32)
            mapy = np.repeat(yy[:, None], W, 1).astype(np.float32)
            f = cv2.remap(f, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REFLECT)
            # színtisztasági foltok (magenta/zöld) a degauss alatt
            blot = cv2.resize(rng.random((6, 10)).astype(np.float32), (W, H), interpolation=cv2.INTER_CUBIC)
            tint = np.dstack([blot * 30, (1 - blot) * 30, blot * 35]) * a
            f = f * (0.8 + 0.35 * a) + tint
        f = f.copy()
        f[1::3] *= 0.85  # finom scanline
        res.append(np.clip(f, 0, 255).astype(np.uint8))
    return res


def main():
    out_path = sys.argv[1]
    g = float(sys.argv[2])
    specs = []
    for s in sys.argv[3:]:
        mode = "fill"
        if s.endswith(":fit"):
            s, mode = s[:-4], "fit"
        p, ss, d = s.rsplit(":", 2)
        specs.append((p, float(ss), float(d), mode))
    rng = np.random.default_rng(42)
    gn = max(2, int(round(g * FPS)))
    segs = [frames_of(p, ss, d, m) for p, ss, d, m in specs]
    black = np.zeros((H, W, 3), np.uint8)

    video = []
    video += mode_switch(black, segs[0][0], gn, rng)
    for i, sg in enumerate(segs):
        video += sg
        nxt = segs[i + 1][0] if i + 1 < len(segs) else black
        video += mode_switch(sg[-1], nxt, gn, rng)

    tmp = tempfile.mkdtemp()
    vpath = os.path.join(tmp, "v.mp4")
    enc = subprocess.Popen(
        ["ffmpeg", "-loglevel", "error", "-y", "-f", "rawvideo", "-pix_fmt", "bgr24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", vpath],
        stdin=subprocess.PIPE,
    )
    for f in video:
        enc.stdin.write(f.tobytes())
    enc.stdin.close()
    enc.wait()

    # hang: zaj – klip – zaj – klip – … – zaj
    gd = gn / FPS
    args = ["ffmpeg", "-loglevel", "error", "-y", "-i", vpath]
    fc = []
    labels = []
    idx = 1
    click = os.environ.get("PORGES_KATTANAS", "")

    def noise_part():
        """Váltás hangja: halk relékattanás + nagyon halk degauss-búgás (ha van kattanás-fájl), különben halk zizegés."""
        nonlocal idx
        if click and os.path.exists(click):
            args.extend(["-i", click])
            fc.append(f"[{idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:{gd:.4f},volume=0.35,"
                      f"afade=t=out:st={gd*0.6:.3f}:d={gd*0.4:.3f}[a{idx}]")
        else:
            args.extend(["-f", "lavfi", "-i", f"anoisesrc=d={gd:.4f}:c=pink:a=0.05:r=48000"])
            fc.append(f"[{idx}:a]lowpass=f=3000,aformat=sample_rates=48000:channel_layouts=stereo,afade=t=in:d={gd/3:.3f},afade=t=out:st={gd*2/3:.3f}:d={gd/3:.3f}[a{idx}]")
        labels.append(f"[a{idx}]")
        idx += 1

    noise_part()
    for p, ss, d, _m in specs:
        dd = int(round(d * FPS)) / FPS
        args.extend(["-ss", f"{ss}", "-t", f"{dd:.4f}", "-i", p])  # ugyanaz a vágópont, mint a képnél
        fc.append(f"[{idx}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=0:{dd:.4f},volume=0.55,afade=t=in:d=0.05,afade=t=out:st={max(0, dd-0.08):.3f}:d=0.08[a{idx}]")
        labels.append(f"[a{idx}]")
        idx += 1
        noise_part()
    fc.append("".join(labels) + f"concat=n={len(labels)}:v=0:a=1[a]")
    args += ["-filter_complex", ";".join(fc), "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", out_path]
    subprocess.run(args, check=True)
    print(f"{out_path}: {len(video)/FPS:.2f} mp")


if __name__ == "__main__":
    main()
