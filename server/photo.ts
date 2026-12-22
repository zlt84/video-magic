import fsp from "node:fs/promises";
import path from "node:path";
import type { Crop, Scene, Take } from "../shared/types.ts";
import { runFfmpeg } from "./ffmpeg.ts";
import { HttpError, type ProjectStore } from "./store.ts";

/**
 * Valódi fotó → 16:9-es kezdőkép. Nincs AI, nincs költség: csak kivágás és átméretezés.
 * Az ffmpeg 7 az EXIF elforgatást is alkalmazza, így a kivágás egyezik azzal, amit a böngésző mutat.
 */
export async function cropToKeyframe(store: ProjectStore, scene: Scene, crop: Crop): Promise<Take> {
  if (!store.refs().includes(crop.ref)) throw new HttpError(400, `Nincs ilyen referenciakép: ${crop.ref}`);
  const c = {
    ref: crop.ref,
    x: clamp(crop.x),
    y: clamp(crop.y),
    w: Math.min(1, Math.max(0.05, crop.w)),
  };
  const { width, height } = store.project;
  const aspect = height / width;
  // A magasság a szélességből adódik (képpontban 16:9). A kilógást az ffmpeg 'min'-nel vágjuk le.
  const vf =
    `crop=w='min(iw*${c.w}\\,iw)':h='min(iw*${c.w}*${aspect}\\,ih)':x='min(iw*${c.x}\\,iw-out_w)':y='min(ih*${c.y}\\,ih-out_h)',` +
    `scale=${width}:${height}:flags=lanczos,setsar=1`;

  const dir = store.p("outputs", scene.id);
  await fsp.mkdir(dir, { recursive: true });
  const id = crypto.randomUUID().slice(0, 8);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const out = path.join(dir, `${stamp}_crop_${path.parse(c.ref).name}_${id}.jpg`);
  await runFfmpeg(["-i", store.p("refs", c.ref), "-vf", vf, "-frames:v", "1", "-q:v", "2", out]);

  const file = path.relative(store.dir, out).split(path.sep).join("/");
  const take: Take = {
    id,
    kind: "image",
    mode: "crop",
    model: "photo-crop",
    prompt: `${c.ref} @ x=${c.x.toFixed(3)} y=${c.y.toFixed(3)} w=${c.w.toFixed(3)}`,
    status: "done",
    file,
    estCostUsd: 0,
    createdAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  scene.crop = c;
  scene.takes.unshift(take);
  scene.keyframe = file;
  await store.save();
  return take;
}

function clamp(v: number) {
  return Math.min(1, Math.max(0, Number(v) || 0));
}
