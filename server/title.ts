import fsp from "node:fs/promises";
import path from "node:path";
import type { TitleCard } from "../shared/types.ts";
import { ROOT } from "./store.ts";

/**
 * Animált főcím ASS-feliratként (libass) — az ffmpeg-static ebben a buildben nem tartalmaz
 * drawtext szűrőt, a libass viszont benne van, és többet is tud: betűköz, elmosás, időzített
 * átlátszóság- és méretanimáció.
 *
 * CRT-hatás: a cím egy vékony, fénylő vízszintes vonalból nyílik ki (mint egy képcső bekapcsolása),
 * kettőt villan, egy pillanatra piros–kék színszórás látszik rajta, aztán letisztul, majd lassan elhalványul.
 */

export const TITLE_FONT_FILE = "Poppins-Light.ttf";
const FONT_NAME = "Poppins Light";

export const DEFAULT_TITLE: TitleCard = {
  enabled: true,
  text: "ONE LAST BOOT",
  subtitle: "Egy utolsó rendszerindítás",
  start: 5.5,
  duration: 7,
  fadeOut: 2,
};

/** ASS idő: h:mm:ss.cc */
function t(sec: number) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const cs = Math.round((s % 60) * 100);
  const ss = Math.floor(cs / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(ss).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

function esc(text: string) {
  return text.replace(/[{}]/g, "").replace(/\n/g, "\\N");
}

/** @param offset a film elejétől számított eltolás (pl. az intro hossza), másodpercben */
export function buildTitleAss(cfg: TitleCard, offset: number, width: number, height: number): string {
  const s = offset + cfg.start;
  const e = s + cfg.duration;
  const fadeMs = Math.round(Math.min(cfg.fadeOut, cfg.duration / 2) * 1000);
  const cx = Math.round(width / 2);
  const cy = Math.round(height * 0.47);
  const subY = Math.round(cy + height * 0.075);
  const scale = height / 1080;
  const titleSize = Math.round(84 * scale);
  const subSize = Math.round(34 * scale);

  // Villogás: be (fényes) → ki → be → félig → teljesen be
  const flicker =
    "\\alpha&HFF&\\t(0,1,\\alpha&H10&)\\t(70,71,\\alpha&HD0&)\\t(130,131,\\alpha&H00&)\\t(210,211,\\alpha&HA0&)\\t(260,620,\\alpha&H00&)";
  // Képcső-bekapcsolás: vízszintes vonalból nyílik ki, a ragyogás letisztul
  const crtOpen = "\\fscy4\\fscx112\\t(0,180,\\fscy100\\fscx100)\\blur6\\t(0,600,\\blur0.6)";

  const main = `{\\an5\\pos(${cx},${cy})${crtOpen}${flicker}\\fad(0,${fadeMs})}${esc(cfg.text)}`;
  // Színszórás: piros és kék másolat, enyhén eltolva, fél másodperc alatt eltűnik
  const ca = (color: string, dx: number) =>
    `{\\an5\\pos(${cx + dx},${cy})\\c${color}\\blur3\\fscy4\\t(0,180,\\fscy100)\\alpha&HFF&\\t(0,1,\\alpha&H70&)\\t(70,71,\\alpha&HE0&)\\t(130,131,\\alpha&H80&)\\t(200,520,\\alpha&HFF&)}${esc(cfg.text)}`;
  const caEnd = s + 0.6;

  // Sötét, puha derengés a szöveg mögött az olvashatóságért (mozgalmas háttér előtt is)
  const halo = (text: string, x: number, y: number, style: string, from: number) =>
    `Dialogue: 0,${t(s + from)},${t(e)},${style},,0,0,0,,{\\an5\\pos(${x},${y})\\c&H000000&\\3c&H000000&\\bord${Math.round(6 * scale)}\\blur${Math.round(14 * scale)}\\alpha&HFF&\\t(${style === "Title" ? "200,900" : "0,900"},\\alpha&H9A&)\\fad(0,${fadeMs})}${esc(text)}`;

  const lines = [
    halo(cfg.text, cx, cy, "Title", 0),
    `Dialogue: 0,${t(s)},${t(caEnd)},Title,,0,0,0,,${ca("&H004040FF&", Math.round(5 * scale))}`,
    `Dialogue: 0,${t(s)},${t(caEnd)},Title,,0,0,0,,${ca("&H00FF8040&", -Math.round(5 * scale))}`,
    `Dialogue: 1,${t(s)},${t(e)},Title,,0,0,0,,${main}`,
  ];
  if (cfg.subtitle?.trim()) {
    lines.push(halo(cfg.subtitle, cx, subY, "Sub", 0.7));
    lines.push(`Dialogue: 1,${t(s + 0.7)},${t(e)},Sub,,0,0,0,,{\\an5\\pos(${cx},${subY})\\blur0.4\\fad(900,${fadeMs})}${esc(cfg.subtitle)}`);
  }

  // Törtfehér: #F2EEE6 → ASS (AABBGGRR) &H00E6EEF2
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes
WrapStyle: 2

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Title,${FONT_NAME},${titleSize},&H00E6EEF2,&H00E6EEF2,&H00000000,&H96000000,0,0,0,0,100,100,${Math.round(22 * scale)},0,1,0,${(1.5 * scale).toFixed(1)},5,0,0,0,1
Style: Sub,${FONT_NAME},${subSize},&H10D8DEE2,&H10D8DEE2,&H00000000,&H96000000,0,0,0,0,100,100,${Math.round(9 * scale)},0,1,0,${(1.2 * scale).toFixed(1)},5,0,0,0,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${lines.join("\n")}
`;
}

/** A címfájl és a betűtípus előkészítése a munkamappában (relatív utakkal, hogy Windowson se kelljen escape-elni). */
export async function prepareTitle(workDir: string, cfg: TitleCard, offset: number, width: number, height: number) {
  await fsp.mkdir(path.join(workDir, "fonts"), { recursive: true });
  await fsp.copyFile(path.join(ROOT, "assets", "fonts", TITLE_FONT_FILE), path.join(workDir, "fonts", TITLE_FONT_FILE));
  await fsp.writeFile(path.join(workDir, "title.ass"), buildTitleAss(cfg, offset, width, height), "utf8");
  return "ass=title.ass:fontsdir=fonts";
}
