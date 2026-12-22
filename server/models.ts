import type { ModelInfo, ProviderId, TakeKind } from "../shared/types.ts";
export { estimateUsd, pickDuration } from "../shared/types.ts";

/**
 * Modell-regiszter. Új modell felvétele: egy új bejegyzés ide,
 * és ha új provider kell, egy fájl a providers/ mappába.
 *
 * Az árak becslések (fal.ai oldalai alapján, 2026-12). A valós díjat a fal
 * dashboard mutatja — a keret-figyelő ezekkel a becslésekkel számol.
 */
export interface ModelDef extends ModelInfo {
  /** fal endpoint vagy comfy workflow fájlnév */
  endpoint?: string;
}

export const MODELS: ModelDef[] = [
  // ---------- KÉP ----------
  {
    id: "nano-banana-edit",
    label: "Nano Banana (edit, referenciákkal)",
    kind: "image",
    provider: "fal",
    endpoint: "fal-ai/nano-banana/edit",
    priceHint: "≈ $0.04 / kép",
    supportsRefs: true,
    price: { base: 0.04 },
  },
  {
    id: "nano-banana-pro-edit",
    label: "Nano Banana Pro (edit, referenciákkal, jobb minőség és felirat)",
    kind: "image",
    provider: "fal",
    endpoint: "fal-ai/nano-banana-pro/edit",
    priceHint: "$0.15 / kép (2K)",
    supportsRefs: true,
    price: { base: 0.15 },
  },
  {
    id: "flux-kontext-pro",
    label: "FLUX Kontext Pro (1 referencia)",
    kind: "image",
    provider: "fal",
    endpoint: "fal-ai/flux-pro/kontext",
    priceHint: "≈ $0.04 / kép",
    supportsRefs: true,
    price: { base: 0.04 },
  },
  {
    id: "comfy-image",
    label: "Helyi ComfyUI kép (workflows/image.json)",
    kind: "image",
    provider: "comfy",
    endpoint: "image.json",
    priceHint: "ingyenes (saját GPU)",
    supportsRefs: true,
    price: { base: 0 },
  },
  {
    id: "mock-image",
    label: "Mock kép (teszt, ingyenes)",
    kind: "image",
    provider: "mock",
    priceHint: "ingyenes",
    supportsRefs: true,
    price: { base: 0 },
  },

  // ---------- VIDEÓ ----------
  ...(
    [
      ["push-in", "Lassú közelítés"],
      ["pull-out", "Lassú távolodás"],
      ["pan-right", "Lassú pásztázás jobbra"],
      ["pan-left", "Lassú pásztázás balra"],
    ] as const
  ).map(
    ([dir, label]): ModelDef => ({
      id: `cam-${dir}`,
      label: `${label} (fotó változatlan, ingyenes)`,
      kind: "video",
      provider: "local",
      endpoint: dir,
      priceHint: "ingyenes (ffmpeg)",
      supportsRefs: false,
      durations: [2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 15],
      price: { base: 0 },
    }),
  ),
  {
    id: "kling-2.5-turbo-pro",
    label: "Kling 2.5 Turbo Pro (i2v)",
    kind: "video",
    provider: "fal",
    endpoint: "fal-ai/kling-video/v2.5-turbo/pro/image-to-video",
    priceHint: "$0.35 / 5 mp, +$0.07 / mp",
    supportsRefs: false,
    durations: [5, 10],
    price: { base: 0.35, baseSec: 5, perSec: 0.07 },
  },
  {
    id: "kling-2.6-pro",
    label: "Kling 2.6 Pro (i2v, hang nélkül)",
    kind: "video",
    provider: "fal",
    endpoint: "fal-ai/kling-video/v2.6/pro/image-to-video",
    priceHint: "$0.07 / mp (hang nélkül)",
    supportsRefs: false,
    durations: [5, 10],
    price: { base: 0.35, baseSec: 5, perSec: 0.07 },
  },
  {
    id: "veo-3.1-fast",
    label: "Veo 3.1 Fast (i2v, 1080p, hang nélkül)",
    kind: "video",
    provider: "fal",
    endpoint: "fal-ai/veo3.1/fast/image-to-video",
    priceHint: "$0.10 / mp (4, 6 vagy 8 mp)",
    supportsRefs: false,
    durations: [4, 6, 8],
    price: { base: 0.4, baseSec: 4, perSec: 0.1 },
  },
  {
    id: "comfy-wan-i2v",
    label: "Helyi Wan 2.2 i2v (workflows/wan-i2v.json)",
    kind: "video",
    provider: "comfy",
    endpoint: "wan-i2v.json",
    priceHint: "ingyenes (saját GPU)",
    supportsRefs: false,
    durations: [5],
    price: { base: 0 },
  },
  {
    id: "mock-video",
    label: "Mock videó (teszt, ingyenes)",
    kind: "video",
    provider: "mock",
    priceHint: "ingyenes",
    supportsRefs: false,
    durations: [5, 10],
    price: { base: 0 },
  },
];

export function getModel(id: string): ModelDef {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw new Error(`Ismeretlen modell: ${id}`);
  return m;
}

export function publicModels(): ModelInfo[] {
  return MODELS.map(({ endpoint: _p, ...info }) => info);
}

export function modelsFor(kind: TakeKind, provider?: ProviderId) {
  return MODELS.filter((m) => m.kind === kind && (!provider || m.provider === provider));
}
