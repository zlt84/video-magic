import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fal } from "@fal-ai/client";
import { runFfmpeg } from "../ffmpeg.ts";
import type { ImageJob, Provider, VideoJob } from "./types.ts";

/**
 * fal.ai — egy kulccsal sok modell, kreditalapú (pay-as-you-go) elszámolás.
 * A modellenkénti bemeneti mezőket itt képezzük le (a fal modelloldalak llms.txt sémái alapján).
 */

let configured = false;
function ensureConfigured() {
  if (!process.env.FAL_KEY) throw new Error("Nincs FAL_KEY a .env fájlban.");
  if (!configured) {
    fal.config({ credentials: process.env.FAL_KEY });
    configured = true;
  }
}

// Feltöltött fájlok gyorsítótára (útvonal+mtime → URL), hogy ne töltsük fel újra minden generálásnál.
const uploadCache = new Map<string, string>();

/** A telefonos fotók nagyok: feltöltés előtt max. 1536 px-re kicsinyítjük. */
async function upload(absPath: string): Promise<string> {
  const key = `${absPath}:${fs.statSync(absPath).mtimeMs}`;
  const cached = uploadCache.get(key);
  if (cached) return cached;
  const tmp = path.join(os.tmpdir(), `vm-${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  await runFfmpeg(["-i", absPath, "-vf", "scale='min(2048,iw)':'min(2048,ih)':force_original_aspect_ratio=decrease", "-q:v", "3", "-frames:v", "1", tmp]);
  const buf = await fsp.readFile(tmp);
  await fsp.rm(tmp, { force: true });
  const url = await fal.storage.upload(new Blob([buf], { type: "image/jpeg" }));
  uploadCache.set(key, url);
  return url;
}

async function download(url: string, out: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Letöltés sikertelen: ${res.status} ${url}`);
  await fsp.writeFile(out, Buffer.from(await res.arrayBuffer()));
}

function aspect(w: number, h: number) {
  return Math.abs(w / h - 16 / 9) < 0.05 ? "16:9" : Math.abs(w / h - 9 / 16) < 0.05 ? "9:16" : "auto";
}

async function run<T>(endpoint: string, input: Record<string, unknown>): Promise<T> {
  ensureConfigured();
  const result = await fal.subscribe(endpoint, { input, logs: false });
  return result.data as T;
}

type ImageOut = { images: { url: string; content_type?: string }[] };
type VideoOut = { video: { url: string } };

export const falProvider: Provider = {
  async status() {
    return process.env.FAL_KEY
      ? { available: true, detail: "FAL_KEY beállítva" }
      : { available: false, detail: "Hiányzik a FAL_KEY a .env-ből" };
  },

  async image(job: ImageJob) {
    const endpoint = job.model.endpoint!;
    ensureConfigured();
    const urls = await Promise.all(job.refPaths.map(upload));
    let data: ImageOut;
    if (job.model.id === "nano-banana-pro-edit") {
      if (!urls.length) throw new Error("A Nano Banana Pro edit legalább egy referenciaképet kér.");
      data = await run<ImageOut>(endpoint, {
        prompt: job.prompt,
        image_urls: urls,
        num_images: 1,
        aspect_ratio: job.edit && urls.length === 1 ? "auto" : aspect(job.width, job.height),
        resolution: "2K",
        output_format: "png",
      });
    } else if (job.model.id === "nano-banana-edit") {
      if (!urls.length) throw new Error("A Nano Banana edit legalább egy referenciaképet kér.");
      data = await run<ImageOut>(endpoint, {
        prompt: job.prompt,
        image_urls: urls,
        num_images: 1,
        // Egyképes szerkesztésnél a forrás arányát tartja; több bemenetnél a projekt arányát kérjük, különben a modell a referenciafotó arányát venné át.
        aspect_ratio: job.edit && urls.length === 1 ? "auto" : aspect(job.width, job.height),
        output_format: "png",
      });
    } else if (job.model.id === "flux-kontext-pro") {
      if (!urls.length) throw new Error("A FLUX Kontext egy referenciaképet kér.");
      data = await run<ImageOut>(endpoint, {
        prompt: job.prompt,
        image_url: urls[0],
        ...(job.edit ? {} : { aspect_ratio: aspect(job.width, job.height) }),
        output_format: "png",
      });
    } else {
      throw new Error(`A fal provider nem ismeri ezt a képmodellt: ${job.model.id}`);
    }
    const img = data.images?.[0];
    if (!img) throw new Error("A modell nem adott vissza képet.");
    const ext = img.content_type?.includes("jpeg") ? ".jpg" : img.content_type?.includes("webp") ? ".webp" : ".png";
    const out = job.outBase + ext;
    await download(img.url, out);
    return out;
  },

  async video(job: VideoJob) {
    const endpoint = job.model.endpoint!;
    ensureConfigured();
    const start = await upload(job.startImage);
    const duration = String(job.duration);
    let data: VideoOut;
    if (job.model.id === "kling-2.5-turbo-pro") {
      data = await run<VideoOut>(endpoint, {
        prompt: job.prompt,
        image_url: start,
        duration,
        ...(job.negativePrompt ? { negative_prompt: job.negativePrompt } : {}),
      });
    } else if (job.model.id === "kling-2.6-pro") {
      data = await run<VideoOut>(endpoint, {
        prompt: job.prompt,
        start_image_url: start,
        duration,
        generate_audio: false,
        ...(job.negativePrompt ? { negative_prompt: job.negativePrompt } : {}),
      });
    } else if (job.model.id === "veo-3.1-fast") {
      data = await run<VideoOut>(endpoint, {
        prompt: job.prompt,
        image_url: start,
        duration: `${job.duration}s`,
        aspect_ratio: "16:9",
        resolution: "1080p",
        generate_audio: false,
        ...(job.negativePrompt ? { negative_prompt: job.negativePrompt } : {}),
      });
    } else {
      throw new Error(`A fal provider nem ismeri ezt a videómodellt: ${job.model.id}`);
    }
    if (!data.video?.url) throw new Error("A modell nem adott vissza videót.");
    await download(data.video.url, job.outPath);
    return job.outPath;
  },
};
