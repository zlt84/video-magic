"""
A képernyő elé belógó ág maszkja képkockánként.

Az ágat a világos állóképről vágjuk ki (ott élesen sötét a világító üveg előtt, és barnás, míg a repedések kékesek),
majd a Kling-háttér képkockái közti optikai áramlással (Farneback) visszük együtt a széllel.
"""
import cv2
import numpy as np

W, H = 1920, 1080
QUAD = np.int32([(557, 286), (1307, 179), (1386, 721), (643, 857)])


def still_twig(still_path):
    still = cv2.imread(still_path)
    if still.shape[:2] != (H, W):
        still = cv2.resize(still, (W, H))
    qm = np.zeros((H, W), np.uint8)
    cv2.fillPoly(qm, [QUAD], 255)
    qm = cv2.dilate(qm, np.ones((15, 15), np.uint8))  # a keret széléig
    lum = cv2.cvtColor(still, cv2.COLOR_BGR2GRAY).astype(np.float32)
    bh = cv2.morphologyEx(lum, cv2.MORPH_BLACKHAT, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
    dark = np.clip((bh - 10) / 25, 0, 1)
    rb = still[..., 2].astype(np.float32) - still[..., 0].astype(np.float32)
    brown = np.clip((rb + 6) / 14, 0, 1)  # az ág barnás/szürkés, a repedés kékes
    m = dark * brown * (qm / 255.0)
    # apró foltok eldobása, az ág összefüggő
    b = (m > 0.3).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(b, 8)
    keep = np.zeros(n, bool)
    keep[1:] = stats[1:, cv2.CC_STAT_AREA] > 400
    m = m * keep[lab]
    m = cv2.dilate(m, np.ones((3, 3), np.uint8))
    m = cv2.GaussianBlur(m.astype(np.float32), (0, 0), 1.0)
    return np.maximum(m, kezi_ag())


def kezi_ag():
    """Az automatikus maszk a csomó alatt elfogy (ott deres, világos az ág): kézzel rajzolt kiegészítés
    a világos állókép (refs/s18-e65c6e23.png) koordinátáiban."""
    ex = np.zeros((H, W), np.uint8)
    main = np.array([(555, 362), (630, 400), (680, 440), (720, 480), (745, 505), (757, 518), (775, 535), (795, 550),
                     (820, 578), (842, 600), (865, 650), (887, 700), (910, 750), (930, 800), (950, 850), (962, 885)], np.int32)
    side = np.array([(845, 600), (900, 606), (950, 621), (1000, 652), (1025, 680)], np.int32)
    cv2.polylines(ex, [main], False, 255, 17, cv2.LINE_AA)
    cv2.polylines(ex, [side], False, 255, 9, cv2.LINE_AA)
    cv2.circle(ex, (757, 520), 15, 255, -1, cv2.LINE_AA)  # a csomó vastagabb
    # vékony ágak lent, a „Press DEL” sorok előtt
    thin1 = np.array([(560, 815), (650, 807), (700, 802), (750, 785), (800, 762), (845, 753), (870, 745)], np.int32)
    thin2 = np.array([(748, 700), (790, 728), (845, 762)], np.int32)
    cv2.polylines(ex, [thin1, thin2], False, 255, 3, cv2.LINE_AA)
    return cv2.GaussianBlur(ex, (0, 0), 1.5).astype(np.float32) / 255.0


class TwigTracker:
    """Képkockánként: az ág maszkja ÉS a világos állóképről vett, nappali fényű színe, a széllel együtt mozgatva.
    Így a képernyő előtt az ág nem sötétül el, amikor a képcső világítani kezd."""

    def __init__(self, first_dark_frame, still_path):
        self.m0 = still_twig(still_path)
        st = cv2.imread(still_path)
        self.still = cv2.resize(st, (W, H)) if st.shape[:2] != (H, W) else st
        self.cl = cv2.createCLAHE(3.0, (8, 8))
        self.g0 = self._small(first_dark_frame)
        self.gx, self.gy = np.meshgrid(np.arange(W, dtype=np.float32), np.arange(H, dtype=np.float32))

    def _small(self, f):
        return self.cl.apply(cv2.cvtColor(cv2.resize(f, (W // 2, H // 2), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY))

    def at(self, dark_frame):
        flow = cv2.calcOpticalFlowFarneback(self._small(dark_frame), self.g0, None, 0.5, 4, 21, 5, 7, 1.5, 0)
        flow = cv2.resize(flow, (W, H), interpolation=cv2.INTER_LINEAR) * 2.0
        mx, my = self.gx + flow[..., 0], self.gy + flow[..., 1]
        m = np.clip(cv2.remap(self.m0, mx, my, cv2.INTER_LINEAR), 0, 1)
        # biztonsági ráhagyás: a mozgáskövetés pár pixeles tévedése se engedje az ágra a fényt
        m = cv2.GaussianBlur(cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))), (0, 0), 1.2)
        rgb = cv2.remap(self.still, mx, my, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        return m, rgb
