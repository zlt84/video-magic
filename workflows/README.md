# Helyi ComfyUI workflow-k (RTX 3080)

A `comfy` provider ennek a mappának a workflow-it futtatja a helyi ComfyUI-on
(alapból `http://127.0.0.1:8188`, a `.env`-ben `COMFY_URL`).

## Fájlok

| Fájl            | Modell a felületen        | Mire                         |
|-----------------|---------------------------|------------------------------|
| `image.json`    | Helyi ComfyUI kép         | kezdőkép generálás           |
| `wan-i2v.json`  | Helyi Wan 2.2 i2v         | kép → videó (próbák, tájképek) |

Ezek még nincsenek itt, mert a te gépeden lévő modellekhez és node-okhoz kell igazítani őket.

## Így készítsd el

1. ComfyUI-ban töltsd be a hivatalos Wan 2.2 image-to-video sablont
   (Workflow → Browse Templates → Video → Wan 2.2 5B / 14B I2V).
   10 GB VRAM-ra a 5B változat, vagy a 14B GGUF (Q4–Q6) blockswappel.
2. Próbáld ki egyszer kézzel, hogy fut-e.
3. Írd be a helyőrzőket a megfelelő mezőkbe:
   - pozitív prompt szövegmező → `{{PROMPT}}`
   - negatív prompt → `{{NEGATIVE}}`
   - LoadImage node fájlneve → `{{IMAGE}}`
   - seed → `{{SEED}}`
   - szélesség / magasság → `{{WIDTH}}` / `{{HEIGHT}}` (a szerver 832×480-at ad)
   - képkockaszám (length) → `{{FRAMES}}` (5 mp × 16 fps + 1 = 81)
   - a mentő node fps-e → `{{FPS}}`
4. **Workflow → Export (API)**, és mentsd ide `wan-i2v.json` néven.

Képhez ugyanígy, `image.json`-ként. Referenciaképek: `{{REF1}}` … `{{REF4}}`
(LoadImage node-okba), az első ref `{{IMAGE}}` néven is elérhető.

A kimenetet bármelyik mentő node adhatja (SaveImage, SaveVideo, VHS_VideoCombine) —
a szerver az első kép, illetve videó kimenetet tölti le.
