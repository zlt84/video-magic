"""One Last Boot – végső simítás: hóesés, enyhe egységesítő grade, filmszemcse.
Használat:
  python3 vegso_simitas.py in.mp4 timeline.json out_video.mp4          (teljes render, hang nélkül)
  python3 vegso_simitas.py in.mp4 timeline.json --test t1 t2 ... outdir (állóképek)
"""
import sys, json, subprocess, math
import numpy as np, cv2

W, H, FPS = 1920, 1080, 24
INTRO = 9.51

# jelenet -> (hó intenzitás, pehelyméret-szorzó)
SNOW = {
    's13': (0.55, 1.0), 's14': (0.8, 1.0), 's15': (0.8, 1.0), 's16': (0.8, 1.1),
    's17': (0.55, 1.7), 's32': (0.5, 1.6), 's18': (0.6, 1.6), 's28': (0.6, 1.6),
    's24': (0.6, 1.6), 's25': (0.9, 1.0), 's26': (1.0, 1.0),
}
SNOW = {}  # a felhasználó kérésére kivéve (nem volt elég élethű)
GRADE = {f's{i:02d}' for i in range(1, 17)} | {'s27'}
NO_GRAIN = {'s33'}

rng = np.random.default_rng(1995)

def layer(n, rmin, rmax, vmin, vmax, sway):
    return dict(x0=rng.uniform(0, W + 200, n), y0=rng.uniform(0, H + 200, n),
                r=rng.uniform(rmin, rmax, n), v=rng.uniform(vmin, vmax, n),
                drift=rng.uniform(-25, 10, n), amp=rng.uniform(4, sway, n),
                w=rng.uniform(0.4, 1.3, n), ph=rng.uniform(0, 6.28, n),
                a=rng.uniform(0.55, 1.0, n))

FAR = layer(900, 0.9, 1.6, 35, 65, 14)
MID = layer(260, 1.8, 3.2, 80, 130, 22)
NEAR = layer(22, 6, 11, 190, 280, 35)

def pos(L, t, k):
    x = (L['x0'][:k] + L['drift'][:k] * t + L['amp'][:k] * np.sin(L['w'][:k] * t + L['ph'][:k])) % (W + 200) - 100
    y = (L['y0'][:k] + L['v'][:k] * t) % (H + 200) - 100
    return x, y

def draw(img, L, t, k, scale, alpha_mul):
    if k <= 0:
        return
    x, y = pos(L, t, k)
    for xi, yi, ri, ai in zip(x, y, L['r'][:k] * scale, L['a'][:k]):
        c = int(255 * ai * alpha_mul)
        cv2.circle(img, (int(xi * 16), int(yi * 16)), max(1, int(ri * 16)), c, -1, cv2.LINE_AA, 4)

def snow_layer(t, inten, scale):
    far = np.zeros((H, W), np.uint8); mid = np.zeros((H, W), np.uint8)
    draw(far, FAR, t, int(len(FAR['r']) * inten), scale, 0.75)
    draw(mid, MID, t, int(len(MID['r']) * inten), scale, 0.9)
    mid = cv2.GaussianBlur(mid, (0, 0), 0.9 * scale)
    q = np.zeros((H // 4, W // 4), np.uint8)
    x, y = pos(NEAR, t, int(len(NEAR['r']) * inten))
    for xi, yi, ri, ai in zip(x, y, NEAR['r'] * scale, NEAR['a']):
        cv2.circle(q, (int(xi / 4 * 16), int(yi / 4 * 16)), max(1, int(ri / 4 * 16)), int(150 * ai), -1, cv2.LINE_AA, 4)
    q = cv2.GaussianBlur(q, (0, 0), 1.6 * scale)
    near = cv2.resize(q, (W, H), interpolation=cv2.INTER_LINEAR)
    return cv2.add(cv2.add(far, mid), near)

def screen(f, L, alpha):
    L = cv2.convertScaleAbs(L, alpha=alpha)
    L3 = cv2.merge([L, L, cv2.convertScaleAbs(L, alpha=0.96)])  # leheletnyi kék
    inv = cv2.subtract(255, f)
    return cv2.add(f, cv2.multiply(inv, L3, scale=1 / 255))

# enyhe S-görbe a nappali/külső jelenetekhez
xs = np.arange(256) / 255.0
s = xs - 0.03 * np.sin(2 * math.pi * xs)
LUT = np.clip(s * 255, 0, 255).astype(np.uint8)

# szemcse
GR = []
for i in range(12):
    n = rng.normal(0, 3.2, (H, W)).astype(np.float32)
    n = cv2.GaussianBlur(n, (0, 0), 0.6) * 1.35
    pos_ = cv2.merge([np.clip(n, 0, 255).astype(np.uint8)] * 3)
    neg_ = cv2.merge([np.clip(-n, 0, 255).astype(np.uint8)] * 3)
    GR.append((pos_, neg_))

def scene_at(t, tl):
    for sid, st, d in tl:
        if st <= t < st + d:
            return sid, t - st, d
    return None, 0, 0

def process(f, i, tl):
    t = i / FPS
    if t < INTRO:
        return f
    sid, lt, d = scene_at(t, tl)
    if sid is None:
        return f
    if sid in GRADE:
        f = cv2.LUT(f, LUT)
    if sid in SNOW:
        inten, sc = SNOW[sid]
        a = 1.0
        if sid == 's28':
            a = max(0.0, 1 - lt / 2.8)
        if sid == 's26':
            a = min(1.0, max(0.0, (d - 1.5 - lt) / 1.6))
        if a > 0.01:
            f = screen(f, snow_layer(t, inten, sc), a)
    if sid not in NO_GRAIN and not (sid == 's26' and lt > d - 1.6):
        p, n = GR[i % 12]
        f = cv2.subtract(cv2.add(f, p), n)
    return f

def main():
    src, tlp = sys.argv[1], sys.argv[2]
    tl = json.load(open(tlp))
    if sys.argv[3] == '--test':
        out = sys.argv[-1]
        for ts in sys.argv[4:-1]:
            tt = float(ts); i = round(tt * FPS)
            raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-ss', str(i / FPS), '-i', src, '-frames:v', '1',
                                  '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'], capture_output=True).stdout
            f = np.frombuffer(raw, np.uint8).reshape(H, W, 3).copy()
            cv2.imwrite(f'{out}/t_{ts}.png', process(f, i, tl))
        return
    dst = sys.argv[3]
    i0, i1 = int(sys.argv[4]), int(sys.argv[5])
    dec = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-ss', '%.6f' % (i0 / FPS), '-i', src,
                            '-frames:v', str(i1 - i0), '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-'],
                           stdout=subprocess.PIPE)
    enc = subprocess.Popen(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}',
                            '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'medium', '-crf', '17',
                            '-pix_fmt', 'yuv420p', '-movflags', '+faststart', dst], stdin=subprocess.PIPE)
    i = i0; sz = W * H * 3
    while True:
        b = dec.stdout.read(sz)
        if len(b) < sz:
            break
        f = np.frombuffer(b, np.uint8).reshape(H, W, 3).copy()
        enc.stdin.write(process(f, i, tl).tobytes())
        i += 1
        if i % 240 == 0:
            print('frame', i, flush=True)
    enc.stdin.close(); enc.wait()
    print('kész', i, flush=True)

if __name__ == '__main__':
    main()
