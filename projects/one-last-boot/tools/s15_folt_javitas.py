#!/usr/bin/env python3
"""s15 – a háttérben, a ház előtti úton felbukkanó, majd eltűnő Kling-műtermék kitakarása:
a kis területet a felvétel időbeli mediánjával (álló háttér) helyettesítjük, lágy széllel.
python3 tools/s15_folt_javitas.py be.mp4 ki.mp4"""
import sys, subprocess, cv2, numpy as np
src, dst = sys.argv[1:3]
X0, X1, Y0, Y1 = 1540, 1745, 335, 400
cap = cv2.VideoCapture(src)
fr = []
while True:
    ok, f = cap.read()
    if not ok: break
    fr.append(f)
H, W = fr[0].shape[:2]
P = 14
crops = np.stack([f[Y0-P:Y1+P, X0-P:X1+P] for f in fr])
med = np.median(crops, 0).astype(np.float32)
m = np.zeros(crops.shape[1:3], np.float32); m[P:-P, P:-P] = 1
m = cv2.GaussianBlur(m, (0, 0), 5)[..., None]
fps = cap.get(cv2.CAP_PROP_FPS)
enc = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(fps), '-i', '-',
                        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', dst], stdin=subprocess.PIPE)
for f, c in zip(fr, crops):
    o = f.copy()
    o[Y0-P:Y1+P, X0-P:X1+P] = np.clip(c * (1 - m) + med * m, 0, 255).astype(np.uint8)
    enc.stdin.write(o.tobytes())
enc.stdin.close(); enc.wait()
