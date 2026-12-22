"""
Szürkületi (kék órás) színezés a monitoros közeliekhez, hogy illeszkedjenek a szenteste totálokhoz (s14–s16, s25–s26).
A fotók szinte egy időben készültek; a közeliken a telefon csak világosabbra exponált, ezért nappalinak hatnak.
A fényeket (LED, boot-kép, képernyőfény) a színezés UTÁN kell rátenni, hogy azok ne sötétüljenek.
"""
import cv2
import numpy as np

EXPOSURE = 0.74     # összfényesség
GAMMA = 1.12        # mélyebb árnyékok
COOL = (1.10, 0.98, 0.86)  # B, G, R szorzó – hideg, kékes
SAT = 0.85
SHADOW_BLUE = (0.022, 0.010, 0.0)  # kékes árnyalat az árnyékokba (B, G, R)


def dusk(frame):
    """BGR uint8/float → BGR float32 (0–255)."""
    f = frame.astype(np.float32) / 255.0
    f = np.power(np.clip(f, 0, 1), GAMMA) * EXPOSURE
    f = f * np.float32(COOL)
    g = f.mean(2, keepdims=True)
    f = g + (f - g) * SAT
    shadow = np.clip(1 - g * 2.2, 0, 1)
    f = f + shadow * np.float32(SHADOW_BLUE)
    return np.clip(f * 255.0, 0, 255)
