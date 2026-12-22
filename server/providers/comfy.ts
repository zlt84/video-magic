import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { ROOT } from "../store.ts";
import type { ImageJob, Provider, VideoJob } from "./types.ts";

/**
 * Helyi ComfyUI a saját GPU-n (pl. Wan 2.2 az RTX 3080-on).
 *
 * Használat: a ComfyUI-ban összerakott workflow-t "Export (API)" formátumban mentsd a
 * workflows/ mappába (image.json, wan-i2v.json), és a megfelelő mezőkbe írd be a helyőrzőket:
 *   "{{PROMPT}}" "{{NEGATIVE}}" "{{IMAGE}}" (kezdőkép / 1. ref) "{{REF1}}".."{{REF4}}"
 *   "{{SEED}}" "{{WIDTH}}" "{{HEIGHT}}" "{{FRAMES}}" "{{FPS}}"
 * A számos helyőrzők (SEED, WIDTH, HEIGHT, FRAMES, FPS) számként kerülnek be.
 * Részletek: workflows/README.md
 */

const url = () => (process.env.COMFY_URL ?? "http://127.0.0.1:8188").replace(/\/$/, "");
const NUMERIC = new Set(["SEED", "WIDTH", "HEIGHT", "FRAMES", "FPS"]);

async function uploadImage(absPath: string): Promise<string> {
  const form = new FormData();
  const buf = await fsp.readFile(absPath);
  form.append("image", new Blob([buf]), path.basename(absPath));
  form.append("overwrite", "true");
  const res = await fetch(`${url()}/upload/image`, { method: "POST", body: form });
  if (!res.ok) throw new Error(`ComfyUI feltöltés sikertelen: ${res.status}`);
  const j = (await res.json()) as { name: string; subfolder?: string };
  return j.subfolder ? `${j.subfolder}/${j.name}` : j.name;
}

function fill(node: unknown, vars: Record<string, string | number>): unknown {
  if (typeof node === "string") {
    const exact = node.match(/^\{\{(\w+)\}\}$/);
    if (exact && exact[1] in vars) return NUMERIC.has(exact[1]) ? Number(vars[exact[1]]) : vars[exact[1]];
    return node.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
  }
  if (Array.isArray(node)) return node.map((n) => fill(n, vars));
  if (node && typeof node === "object") return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, fill(v, vars)]));
  return node;
}

type OutFile = { filename: string; subfolder: string; type: string };

async function runWorkflow(file: string, vars: Record<string, string | number>, want: "image" | "video"): Promise<OutFile> {
  const wfPath = path.join(ROOT, "workflows", file);
  if (!fs.existsSync(wfPath)) throw new Error(`Hiányzik a workflow: workflows/${file} (lásd workflows/README.md)`);
  const workflow = fill(JSON.parse(await fsp.readFile(wfPath, "utf8")), vars);
  const res = await fetch(`${url()}/prompt`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ prompt: workflow, client_id: "video-magic" }),
  });
  if (!res.ok) throw new Error(`ComfyUI /prompt hiba: ${res.status} ${await res.text()}`);
  const { prompt_id } = (await res.json()) as { prompt_id: string };

  const deadline = Date.now() + 45 * 60_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const h = await fetch(`${url()}/history/${prompt_id}`);
    if (!h.ok) continue;
    const hist = (await h.json()) as Record<string, { status?: { status_str?: string; messages?: unknown }; outputs?: Record<string, Record<string, OutFile[]>> }>;
    const entry = hist[prompt_id];
    if (!entry) continue;
    if (entry.status?.status_str === "error") throw new Error("A ComfyUI workflow hibával állt le (nézd meg a ComfyUI konzolt).");
    const files = Object.values(entry.outputs ?? {}).flatMap((o) => Object.values(o).flat()).filter((f): f is OutFile => !!f?.filename);
    if (!files.length) continue;
    const isVideo = (f: OutFile) => /\.(mp4|webm|mov|gif)$/i.test(f.filename);
    const pick = want === "video" ? files.find(isVideo) : files.find((f) => !isVideo(f));
    if (pick) return pick;
    throw new Error(`A workflow nem adott ${want === "video" ? "videó" : "kép"} kimenetet.`);
  }
  throw new Error("ComfyUI időtúllépés (45 perc).");
}

async function downloadOut(f: OutFile, outBase: string): Promise<string> {
  const q = new URLSearchParams({ filename: f.filename, subfolder: f.subfolder ?? "", type: f.type ?? "output" });
  const res = await fetch(`${url()}/view?${q}`);
  if (!res.ok) throw new Error(`ComfyUI letöltési hiba: ${res.status}`);
  const out = outBase + path.extname(f.filename).toLowerCase();
  await fsp.writeFile(out, Buffer.from(await res.arrayBuffer()));
  return out;
}

export const comfyProvider: Provider = {
  async status() {
    try {
      const res = await fetch(`${url()}/system_stats`, { signal: AbortSignal.timeout(1500) });
      if (!res.ok) return { available: false, detail: `ComfyUI válasza: ${res.status}` };
      const j = (await res.json()) as { devices?: { name?: string }[] };
      return { available: true, detail: `fut: ${j.devices?.[0]?.name ?? url()}` };
    } catch {
      return { available: false, detail: `nem érhető el: ${url()}` };
    }
  },

  async image(job: ImageJob) {
    const refs = await Promise.all(job.refPaths.slice(0, 4).map(uploadImage));
    const vars: Record<string, string | number> = {
      PROMPT: job.prompt,
      NEGATIVE: "",
      IMAGE: refs[0] ?? "",
      SEED: Math.floor(Math.random() * 2 ** 31),
      WIDTH: job.width,
      HEIGHT: job.height,
    };
    refs.forEach((r, i) => (vars[`REF${i + 1}`] = r));
    const out = await runWorkflow(job.model.endpoint!, vars, "image");
    return downloadOut(out, job.outBase);
  },

  async video(job: VideoJob) {
    const image = await uploadImage(job.startImage);
    const fps = 16; // Wan 2.2 natív fps-e; a durva vágás 24-re konvertál
    const out = await runWorkflow(
      job.model.endpoint!,
      {
        PROMPT: job.prompt,
        NEGATIVE: job.negativePrompt ?? "",
        IMAGE: image,
        SEED: Math.floor(Math.random() * 2 ** 31),
        WIDTH: 832,
        HEIGHT: 480,
        FRAMES: job.duration * fps + 1,
        FPS: fps,
      },
      "video",
    );
    const saved = await downloadOut(out, job.outPath.replace(/\.mp4$/, ""));
    return saved;
  },
};
