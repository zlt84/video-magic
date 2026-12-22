import { spawn } from "node:child_process";
import ffmpegStatic from "ffmpeg-static";

/** Az npm csomag saját ffmpeg binárisa (Windowson is), ha nincs, a PATH-on lévő. */
export const FFMPEG: string = (ffmpegStatic as unknown as string | null) ?? "ffmpeg";

export function runFfmpeg(args: string[], opts: { cwd?: string } = {}): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { windowsHide: true, cwd: opts.cwd });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg hiba (${code}): ${stderr.slice(-800)}`))));
  });
}

/** Egyszerű fájlinfo ffprobe nélkül (az ffmpeg-static csak ffmpeg-et ad): hossz és van-e hangsáv. */
export function probe(file: string): Promise<{ duration?: number; hasAudio: boolean; hasVideo: boolean }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG, ["-hide_banner", "-i", file], { windowsHide: true });
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("error", reject);
    proc.on("close", () => {
      const m = stderr.match(/Duration: (\d+):(\d+):(\d+(?:\.\d+)?)/);
      const duration = m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : undefined;
      resolve({ duration, hasAudio: /Stream #.*Audio:/.test(stderr), hasVideo: /Stream #.*Video:/.test(stderr) });
    });
  });
}
