import { runFfmpeg } from "../ffmpeg.ts";
import type { ImageJob, Provider, VideoJob } from "./types.ts";

/**
 * Ingyenes teszt-provider: a felület és a teljes folyamat kipróbálásához.
 * Kép: az első referenciaképet vágja 16:9-re és véletlenszerűen színezi.
 * Videó: a kezdőképre lassú Ken Burns közelítést tesz.
 */
export const mockProvider: Provider = {
  async status() {
    return { available: true, detail: "teszt-provider, nem kerül pénzbe" };
  },

  async image(job: ImageJob) {
    const out = job.outBase + ".png";
    const hue = Math.round(Math.random() * 60 - 30);
    const bright = (Math.random() * 0.2 - 0.1).toFixed(2);
    const vf = `scale=${job.width}:${job.height}:force_original_aspect_ratio=increase,crop=${job.width}:${job.height},hue=h=${hue},eq=brightness=${bright}`;
    if (job.refPaths[0]) {
      await runFfmpeg(["-i", job.refPaths[0], "-vf", vf, "-frames:v", "1", out]);
    } else {
      await runFfmpeg(["-f", "lavfi", "-i", `color=c=0x334455:s=${job.width}x${job.height}`, "-frames:v", "1", out]);
    }
    await sleep(800);
    return out;
  },

  async video(job: VideoJob) {
    const fps = 24;
    const frames = job.duration * fps;
    // Kisebb felbontáson generálunk, hogy gyors legyen; a durva vágás úgyis átméretezi.
    const w = 960;
    const h = Math.round((w * job.height) / job.width / 2) * 2;
    const vf =
      `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},` +
      `zoompan=z='min(1+0.0008*on,1.2)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${w}x${h}:fps=${fps}`;
    await runFfmpeg(["-loop", "1", "-i", job.startImage, "-vf", vf, "-frames:v", String(frames), "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p", job.outPath]);
    return job.outPath;
  },
};

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
