import { runFfmpeg } from "../ffmpeg.ts";
import type { ImageJob, Provider, VideoJob } from "./types.ts";

/**
 * Helyi, AI nélküli kameramozgás ffmpeg-gel: a kezdőkép (a valódi fotó) egyáltalán nem változik,
 * csak lassan közelít vagy távolodik rá a kamera. Ingyenes, determinisztikus, nincs villódzás.
 * Hóesés, eső, fények: utómunkában (Resolve) rakd rá, így minden jelenetben egységes lesz.
 *
 * A model.endpoint adja az irányt: "push-in" | "pull-out" | "pan-right" | "pan-left"
 */
export const localProvider: Provider = {
  async status() {
    return { available: true, detail: "ffmpeg kameramozgás, ingyenes" };
  },

  async image(_job: ImageJob): Promise<string> {
    throw new Error("A helyi provider csak kameramozgást tud (videó).");
  },

  async video(job: VideoJob) {
    const fps = 24;
    const frames = Math.round(job.duration * fps);
    const W = job.width;
    const H = job.height;
    const amount = 0.08; // 8%-os közelítés a teljes hossz alatt — lassú, alig észrevehető
    // A 'perspective' szűrő szubpixeles (köbös) interpolációval vág ki minden képkockán, így a mozgás
    // teljesen sima — a zoompan egész pixelekre kerekít, és attól "döccen".
    const t = `(in/${frames - 1})`;
    const ease = `(0.5-0.5*cos(PI*${t}))`; // lágy indulás és megállás

    let z: string; // nagyítás
    let cx: string; // a kivágás középpontja
    const cy = "(H/2)";
    switch (job.model.endpoint) {
      case "pull-out":
        z = `(${1 + amount}-${amount}*${ease})`;
        cx = "(W/2)";
        break;
      case "pan-right":
      case "pan-left": {
        z = `${1 + amount}`;
        const dir = job.model.endpoint === "pan-right" ? ease : `(1-${ease})`;
        cx = `(W/(2*${z})+(W-W/${z})*${dir})`;
        break;
      }
      default: // push-in
        z = `(1+${amount}*${ease})`;
        cx = "(W/2)";
    }
    const hw = `(W/(2*${z}))`;
    const hh = `(H/(2*${z}))`;
    const L = `${cx}-${hw}`;
    const R = `${cx}+${hw}`;
    const T = `${cy}-${hh}`;
    const B = `${cy}+${hh}`;
    const vf =
      `scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},setsar=1,` +
      `perspective=x0='${L}':y0='${T}':x1='${R}':y1='${T}':x2='${L}':y2='${B}':x3='${R}':y3='${B}':interpolation=cubic:eval=frame,` +
      `format=yuv420p`;
    await runFfmpeg(["-loop", "1", "-framerate", String(fps), "-i", job.startImage, "-vf", vf, "-frames:v", String(frames), "-r", String(fps), "-c:v", "libx264", "-preset", "medium", "-crf", "16", "-pix_fmt", "yuv420p", job.outPath]);
    return job.outPath;
  },
};
