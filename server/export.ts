import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { probe, runFfmpeg } from "./ffmpeg.ts";
import { HttpError, type ProjectStore } from "./store.ts";
import { prepareTitle } from "./title.ts";
import type { SfxCue } from "../shared/types.ts";

/**
 * Durva vágás: [intro] + a jelenetek sorrendjében a jóváhagyott videók, egységes
 * felbontásra/fps-re hozva, a jelenet hosszára vágva, egymás után fűzve.
 * Ahol még nincs jóváhagyott videó, de van kezdőkép, ott állókép kerül be
 * (így már az első naptól nézhető egy "animatic").
 *
 * Minden darab kap hangsávot (az intro a sajátját, a többi csendet), hogy az összefűzés
 * újrakódolás nélkül menjen, és az intro hangja megmaradjon.
 */
/** Az intro vége feketébe úszik (kép és hang), az első jelenet feketéből úszik be. */
const INTRO_FADE_OUT = 1.0;
const FIRST_SCENE_FADE_IN = 1.0;

export async function exportRoughCut(store: ProjectStore, opts: { stills: boolean }) {
  const { width: W, height: H, fps } = store.project;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const work = store.p("exports", `.tmp-${stamp}`);
  await fsp.mkdir(work, { recursive: true });

  const norm = `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${fps},format=yuv420p`;
  const vEnc = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "18"];
  const aEnc = ["-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2"];
  const silence = ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo"];
  const parts: string[] = [];
  const listing: string[] = [];
  let introDur = 0;
  let introHasAudio = false;
  /** Jelenetek kezdete és vége a kész film idővonalán (mp, introval együtt) */
  const timeline = new Map<string, { start: number; end: number }>();
  let cursor = 0;

  try {
    // --- Intro ---
    const intro = introPath(store);
    if (intro) {
      const info = await probe(intro);
      const out = path.join(work, "000_intro.mp4");
      const d = info.duration ?? 0;
      introDur = d;
      cursor = d;
      const st = Math.max(0, d - INTRO_FADE_OUT).toFixed(3);
      const vf = d > INTRO_FADE_OUT ? `${norm},fade=t=out:st=${st}:d=${INTRO_FADE_OUT}` : norm;
      await runFfmpeg(["-i", intro, "-vf", vf, "-map", "0:v:0", "-an", ...vEnc, out]);
      introHasAudio = !!info.hasAudio;
      parts.push(out);
      introDur = (await probe(out)).duration ?? d;
      cursor = introDur;
      listing.push(`intro\t${info.duration?.toFixed(2) ?? "?"}s\tintro\t${intro}`);
    }

    // --- Jelenetek ---
    for (const [i, scene] of store.scenes.entries()) {
      if (scene.excluded) {
        listing.push(`${scene.id}\tkihagyva a vágásból`);
        continue;
      }
      const video = scene.takes.find((t) => t.id === scene.approvedVideo && t.status === "done" && t.file);
      const out = path.join(work, `${String(i + 1).padStart(3, "0")}.mp4`);
      const dur = String(scene.duration);
      // Intro után az első bekerülő jelenet feketéből úszik be
      const isFirst = parts.length === (intro ? 1 : 0);
      const fadeIn = intro && isFirst ? `,fade=t=in:st=0:d=${Math.min(FIRST_SCENE_FADE_IN, scene.duration / 2)}` : "";
      const vf = norm + fadeIn;
      const nSfx = (scene.sfx ?? []).length;
      const sfxNote = nSfx ? `\t+${nSfx} hang` : "";
      // A darabok csak képet adnak; a teljes hangsáv a végén egy menetben készül (így nem csúszik el a hang).
      if (video) {
        await runFfmpeg(["-i", store.p(video.file!), "-t", dur, "-vf", vf, "-map", "0:v:0", "-an", ...vEnc, out]);
        listing.push(`${scene.id}\t${scene.duration}s\tvideo\t${video.file}${sfxNote}`);
      } else if (opts.stills && scene.keyframe) {
        await runFfmpeg(["-loop", "1", "-framerate", String(fps), "-i", store.p(scene.keyframe), "-t", dur, "-vf", vf, "-map", "0:v:0", "-an", ...vEnc, out]);
        listing.push(`${scene.id}\t${scene.duration}s\tstill\t${scene.keyframe}`);
      } else {
        listing.push(`${scene.id}\t-\tkihagyva (nincs jóváhagyott videó / kezdőkép)`);
        continue;
      }
      parts.push(out);
      // a darab valódi hossza (egész képkockák) – ehhez igazodik minden hang
      const real = (await probe(out)).duration ?? scene.duration;
      timeline.set(scene.id, { start: cursor, end: cursor + real });
      cursor += real;
    }
    if (!parts.length || (intro && parts.length === 1)) throw new HttpError(400, "Nincs mit exportálni: még nincs jóváhagyott videó vagy kezdőkép.");

    const listFile = path.join(work, "list.txt");
    await fsp.writeFile(listFile, parts.map((p) => `file '${p.replace(/\\/g, "/").replace(/'/g, "'\\''")}'`).join("\n"));
    const name = `roughcut_${stamp}.mp4`;
    const title = store.project.titleCard;
    if (title?.enabled && title.text.trim()) {
      // Összefűzés, majd a főcím ráégetése (az intro utáni időponthoz igazítva)
      const joined = path.join(work, "joined.mp4");
      await runFfmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-an", joined]);
      const vf = await prepareTitle(work, title, introDur, W, H);
      try {
        await runFfmpeg(["-i", "joined.mp4", "-vf", vf, ...vEnc, "-an", "-movflags", "+faststart", "final.mp4"], { cwd: work });
      } catch (e) {
        throw new HttpError(500, `A főcím ráégetése nem sikerült (libass?): ${(e as Error).message}`);
      }
      await fsp.copyFile(path.join(work, "final.mp4"), store.p("exports", name));
      listing.unshift(`főcím\t${title.start}s-tól ${title.duration}s\t${title.text}${title.subtitle ? " / " + title.subtitle : ""}`);
    } else {
      await runFfmpeg(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", "-an", "-movflags", "+faststart", store.p("exports", name)]);
    }
    // --- Hangsáv: folyamatos alapzajok + zene a kész filmre ---
    const done = store.p("exports", name);
    const total = cursor;
    const inputs: string[] = ["-f", "lavfi", "-t", total.toFixed(3), "-i", "anullsrc=r=48000:cl=stereo"];
    const chains: string[] = [];
    const labels: string[] = [];
    let k = 2;
    if (intro && introHasAudio) {
      inputs.push("-i", intro);
      const st = Math.max(0, introDur - INTRO_FADE_OUT).toFixed(3);
      chains.push(`[${k}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${introDur.toFixed(3)},afade=t=out:st=${st}:d=${INTRO_FADE_OUT}[b${k}]`);
      labels.push(`[b${k}]`);
      k++;
    }
    // jelenetenkénti hangeffektek, a jelenet valódi kezdőpontjához igazítva
    for (const scene of store.scenes) {
      const T = timeline.get(scene.id);
      if (!T) continue;
      const dur = T.end - T.start;
      for (const c of scene.sfx ?? []) {
        const f = store.p("hang", c.file);
        if (!c.file || !fs.existsSync(f) || c.offset >= dur) continue;
        if (c.fill) inputs.push("-stream_loop", "-1");
        inputs.push("-i", f);
        const len = dur - c.offset;
        const ms = Math.round((T.start + c.offset) * 1000);
        let ch = `[${k}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${c.volume}`;
        if (c.fadeIn) ch += `,afade=t=in:st=0:d=${c.fadeIn}`;
        if (c.fadeOut) ch += `,afade=t=out:st=${Math.max(0, len - c.fadeOut).toFixed(3)}:d=${c.fadeOut}`;
        chains.push(ch + `,adelay=${ms}|${ms}[b${k}]`);
        labels.push(`[b${k}]`);
        k++;
      }
    }
    for (const a of store.project.ambience ?? []) {
      const f = store.p("hang", a.file);
      const A = timeline.get(a.from);
      const B = timeline.get(a.to);
      if (!fs.existsSync(f) || !A || !B) {
        listing.push(`alapzaj kihagyva\t${a.file} (${a.from}–${a.to})`);
        continue;
      }
      // A határon középre igazított átúszás: fél átúszással korábban indul / később ér véget
      const start = Math.max(introDur, A.start + (a.startOffset ?? 0) - (a.startOffset ? 0 : a.fadeIn / 2));
      const end = Math.min(total, (a.endAt !== undefined ? B.start + a.endAt : B.end + a.fadeOut / 2));
      const len = end - start;
      if (len <= 0.05) continue;
      inputs.push("-stream_loop", "-1", "-i", f);
      const ms = Math.round(start * 1000);
      chains.push(
        `[${k}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${a.volume},` +
          `afade=t=in:st=0:d=${Math.min(a.fadeIn, len / 2) || 0.01},afade=t=out:st=${Math.max(0, len - a.fadeOut).toFixed(3)}:d=${Math.min(a.fadeOut, len / 2) || 0.01},` +
          `adelay=${ms}|${ms}[b${k}]`,
      );
      labels.push(`[b${k}]`);
      listing.push(`alapzaj\t${start.toFixed(1)}–${end.toFixed(1)}s\t${a.file} (${a.from}–${a.to})`);
      k++;
    }
    const tracks = store.project.musicTracks ?? [];
    if (tracks.length) {
      for (const m of tracks) {
        const f = store.p("hang", m.file);
        const A = timeline.get(m.startScene);
        if (!fs.existsSync(f) || !A) {
          listing.push(`zene kihagyva\t${m.file}`);
          continue;
        }
        const s0 = Math.max(0, A.start + m.start);
        const E = m.endScene ? timeline.get(m.endScene) : undefined;
        const e0 = Math.min(total, E ? E.start + (m.endOffset ?? 0) : total);
        const len = e0 - s0;
        if (len <= 0.1) continue;
        inputs.push("-ss", m.inPoint.toFixed(3), "-i", f);
        const ms = Math.round(s0 * 1000);
        chains.push(
          `[${k}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${m.volume},` +
            `afade=t=in:st=0:d=${m.fadeIn},afade=t=out:st=${Math.max(0, len - m.fadeOut).toFixed(3)}:d=${m.fadeOut},adelay=${ms}|${ms}[b${k}]`,
        );
        labels.push(`[b${k}]`);
        listing.unshift(`zene\t${s0.toFixed(1)}–${e0.toFixed(1)}s\t${m.file} (a számban ${m.inPoint}s-tól)`);
        k++;
      }
    } else {
      const music = store.project.music;
      const musicFile = music?.file ? store.p("hang", music.file) : "";
      if (music && musicFile && fs.existsSync(musicFile)) {
        const anchor = music.startScene ? timeline.get(music.startScene)?.start : undefined;
        const mStart = anchor !== undefined ? anchor + music.start : introDur + music.start;
        const delay = Math.round(mStart * 1000);
        const fo = Math.max(0, total - music.fadeOut).toFixed(3);
        inputs.push("-i", musicFile);
        chains.push(
          `[${k}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${music.volume},afade=t=in:st=0:d=${music.fadeIn},` +
            `adelay=${delay}|${delay},afade=t=out:st=${fo}:d=${music.fadeOut}[b${k}]`,
        );
        labels.push(`[b${k}]`);
        listing.unshift(`zene\t${mStart.toFixed(1)}s-tól\t${music.file}`);
        k++;
      }
    }
    {
      const tmp = path.join(work, "soundtrack.mp4");
      const fc = [...chains, `[1:a]${labels.join("")}amix=inputs=${labels.length + 1}:duration=first:normalize=0,alimiter=limit=0.89:level=false[a]`].join(";");
      await runFfmpeg(["-i", done, ...inputs, "-filter_complex", fc, "-map", "0:v:0", "-map", "[a]", "-c:v", "copy", ...aEnc, "-shortest", "-movflags", "+faststart", tmp]);
      await fsp.copyFile(tmp, done);
    }
    await fsp.writeFile(store.p("exports", name.replace(/\.mp4$/, ".txt")), listing.join("\n") + "\n");
    return { file: name, clips: parts.length, listing };
  } finally {
    await fsp.rm(work, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Egy jelenet hangeffektjeinek ffmpeg-bemenetei és szűrője.
 * Az 1-es bemenet a csend; a hangok erre keverődnek, a jelenet hosszára vágva.
 */
function sceneAudio(store: ProjectStore, cues: SfxCue[], dur: number) {
  const ok = cues.filter((c) => c.file && fs.existsSync(store.p("hang", c.file)) && c.offset < dur);
  if (!ok.length) return { inputs: [] as string[], filter: [] as string[], map: "1:a:0", note: "" };
  const inputs: string[] = [];
  const chains: string[] = [];
  ok.forEach((c, k) => {
    if (c.fill) inputs.push("-stream_loop", "-1");
    inputs.push("-i", store.p("hang", c.file));
    const len = dur - c.offset;
    const ms = Math.round(c.offset * 1000);
    let f = `[${k + 2}:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${len.toFixed(3)},asetpts=PTS-STARTPTS,volume=${c.volume}`;
    if (c.fadeIn) f += `,afade=t=in:st=0:d=${c.fadeIn}`;
    if (c.fadeOut) f += `,afade=t=out:st=${Math.max(0, len - c.fadeOut).toFixed(3)}:d=${c.fadeOut}`;
    if (ms) f += `,adelay=${ms}|${ms}`;
    chains.push(f + `[s${k}]`);
  });
  const mix = `[1:a]${ok.map((_, k) => `[s${k}]`).join("")}amix=inputs=${ok.length + 1}:duration=first:normalize=0,atrim=0:${dur}[sa]`;
  return { inputs, filter: ["-filter_complex", [...chains, mix].join(";")], map: "[sa]", note: `\t+${ok.length} hang` };
}

/** Az intro abszolút útvonala, ha be van kapcsolva és létezik; ha be van kapcsolva, de hiányzik, hibát dob. */
export function introPath(store: ProjectStore): string | undefined {
  const { intro, useIntro } = store.project;
  if (!intro || useIntro === false) return undefined;
  const abs = path.isAbsolute(intro) ? intro : path.join(store.dir, intro);
  if (!fs.existsSync(abs)) throw new HttpError(400, `Nem található az intro videó: ${abs} (⚙ beállítások)`);
  return abs;
}
