import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fal } from "@fal-ai/client";
import { HttpError, type ProjectStore } from "./store.ts";

/**
 * Hanggenerálás ElevenLabs-modellekkel a fal.ai-on keresztül (ugyanaz a FAL_KEY, kreditből):
 *   - hangeffekt: elevenlabs/sound-effects/v3 — $0.002 / mp, max 30 mp, ismétlődő (loop) változat is
 *   - zene:       elevenlabs/music/v2.5       — $0.60 / megkezdett perc, instrumentális
 * A fájlok a projekt hang/ mappájába kerülnek.
 */

export interface AudioRequest {
  kind: "sfx" | "music";
  prompt: string;
  /** másodperc */
  duration: number;
  loop?: boolean;
  /** fájlnév kiterjesztés nélkül */
  name: string;
}

export function estimateAudioUsd(r: Pick<AudioRequest, "kind" | "duration">) {
  return r.kind === "sfx" ? Math.min(30, Math.max(0.5, r.duration)) * 0.002 : Math.ceil(r.duration / 60) * 0.6;
}

export function audioDir(store: ProjectStore) {
  return store.p("hang");
}

export function listAudio(store: ProjectStore): string[] {
  const dir = audioDir(store);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => /\.(mp3|wav|m4a|ogg|flac)$/i.test(f))
    .sort();
}

function safe(name: string) {
  return (
    name
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-zA-Z0-9_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "hang"
  );
}

export async function generateAudio(store: ProjectStore, r: AudioRequest) {
  if (!process.env.FAL_KEY) throw new HttpError(503, "Nincs FAL_KEY a .env-ben.");
  if (!r.prompt?.trim()) throw new HttpError(400, "Üres prompt.");
  const est = estimateAudioUsd(r);
  const projected = store.spentUsd() + store.pendingUsd() + est;
  if (projected > store.project.budgetUsd + 1e-9) throw new HttpError(402, `Túllépné a keretet: $${projected.toFixed(2)}`);

  fal.config({ credentials: process.env.FAL_KEY });
  let url: string;
  if (r.kind === "sfx") {
    const res = await fal.subscribe("elevenlabs/sound-effects/v3", {
      input: {
        text: r.prompt,
        duration_seconds: Math.min(30, Math.max(0.5, r.duration)),
        loop: !!r.loop,
        prompt_influence: 0.45,
        output_format: "mp3_44100_192",
      },
    });
    url = (res.data as { audio: { url: string } }).audio.url;
  } else {
    const res = await fal.subscribe("elevenlabs/music/v2.5", {
      input: {
        prompt: r.prompt,
        music_length_ms: Math.round(Math.min(600, Math.max(3, r.duration)) * 1000),
        force_instrumental: true,
        output_format: "mp3_48000_192",
      },
    });
    url = (res.data as { audio: { url: string } }).audio.url;
  }

  const dir = audioDir(store);
  await fsp.mkdir(dir, { recursive: true });
  let file = `${safe(r.name)}.mp3`;
  let n = 2;
  while (fs.existsSync(path.join(dir, file))) file = `${safe(r.name)}-${n++}.mp3`;
  const resp = await fetch(url);
  if (!resp.ok) throw new Error(`Letöltés sikertelen: ${resp.status}`);
  await fsp.writeFile(path.join(dir, file), Buffer.from(await resp.arrayBuffer()));

  store.project.audioSpentUsd = (store.project.audioSpentUsd ?? 0) + est;
  await store.save();
  await store.logCost({ audio: file, kind: r.kind, prompt: r.prompt, usd: est });
  return { file, estCostUsd: est };
}
