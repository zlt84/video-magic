#!/usr/bin/env python3
"""s25 – a fa törzse melletti, alakját változtató fehér folt rögzítése: a lassú rázoomot ORB-homográfiával követve
a terület tartalmát végig az első kockáéból vesszük (így a folt nem „él”, csak a kamerával együtt nagyul).
python3 tools/s25_folt_javitas.py be.mp4 ki.mp4"""
import sys, subprocess, cv2, numpy as np
src, dst = sys.argv[1:3]
cap = cv2.VideoCapture(src); fps = cap.get(cv2.CAP_PROP_FPS)
ok, f0 = cap.read(); H, W = f0.shape[:2]
m0 = np.zeros((H, W), np.uint8); cv2.rectangle(m0, (764, 372), (804, 408), 255, -1)
m0 = cv2.GaussianBlur(m0, (0, 0), 4).astype(np.float32) / 255.0
orb = cv2.ORB_create(4000); bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
g0 = cv2.cvtColor(f0, cv2.COLOR_BGR2GRAY); k0, d0 = orb.detectAndCompute(g0, None)
enc = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-',
                        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', dst], stdin=subprocess.PIPE)
enc.stdin.write(f0.tobytes()); i = 1
while True:
    ok, f = cap.read()
    if not ok: break
    k, d = orb.detectAndCompute(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), None)
    ms = sorted(bf.match(d0, d), key=lambda m: m.distance)[:1500]
    A = cv2.estimateAffinePartial2D(np.float32([k0[m.queryIdx].pt for m in ms]), np.float32([k[m.trainIdx].pt for m in ms]),
                                    method=cv2.RANSAC, ransacReprojThreshold=2.0)[0]
    w = cv2.warpAffine(f0, A, (W, H), flags=cv2.INTER_LINEAR)
    mw = cv2.warpAffine(m0, A, (W, H))[..., None]
    o = (f * (1 - mw) + w * mw).astype(np.uint8)
    enc.stdin.write(o.tobytes()); i += 1
enc.stdin.close(); enc.wait(); print(i)
