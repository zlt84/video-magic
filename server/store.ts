import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import type { Project, Scene } from "../shared/types.ts";
import { DEFAULT_TITLE } from "./title.ts";

export const ROOT = path.resolve(import.meta.dirname, "..");
export const PROJECTS_DIR = path.join(ROOT, "projects");

/**
 * Egyszerű JSON-alapú tároló. A projekt mappája:
 *   project.json  — beállítások
 *   scenes.json   — jelenetek + take-ek (ezt szerkesztheti kézzel vagy Claude Code is)
 *   refs/         — referenciaképek
 *   outputs/      — generált képek, videók
 *   exports/      — durva vágások
 *
 * Ha a scenes.json-t kívülről módosítják, a következő lekérésnél újratöltjük.
 */
export class ProjectStore {
  readonly dir: string;
  project!: Project;
  scenes: Scene[] = [];
  private lastScenesWrite = 0;
  private lastProjectWrite = 0;
  private saveChain: Promise<void> = Promise.resolve();

  constructor(readonly id: string) {
    this.dir = path.join(PROJECTS_DIR, id);
  }

  p(...parts: string[]) {
    return path.join(this.dir, ...parts);
  }

  async load() {
    await fsp.mkdir(this.p("refs"), { recursive: true });
    await fsp.mkdir(this.p("outputs"), { recursive: true });
    await fsp.mkdir(this.p("exports"), { recursive: true });
    this.project = withDefaults(JSON.parse(await fsp.readFile(this.p("project.json"), "utf8")));
    this.lastProjectWrite = fs.statSync(this.p("project.json")).mtimeMs;
    const scenesPath = this.p("scenes.json");
    this.scenes = fs.existsSync(scenesPath) ? JSON.parse(await fsp.readFile(scenesPath, "utf8")) : [];
    this.lastScenesWrite = fs.existsSync(scenesPath) ? fs.statSync(scenesPath).mtimeMs : 0;
    for (const s of this.scenes) s.takes ??= [];
    console.log(`[store] betöltve: ${this.scenes.length} jelenet (${this.id})`);
  }

  /**
   * Külső szerkesztés észlelése (pl. Claude Code vagy kézi szerkesztés átírta a scenes.json-t).
   * A jelenetek mezőinél a fájl nyer; a take-eket viszont a szerver kezeli, azoknál a memória nyer.
   */
  async reloadIfChanged(): Promise<boolean> {
    let changed = false;
    try {
      const sm = fs.statSync(this.p("scenes.json")).mtimeMs;
      if (sm > this.lastScenesWrite + 1) {
        const fresh: Scene[] = JSON.parse(await fsp.readFile(this.p("scenes.json"), "utf8"));
        const memScenes = new Map(this.scenes.map((s) => [s.id, s]));
        for (const s of fresh) {
          s.refs ??= [];
          const memScene = memScenes.get(s.id);
          const mem = memScene?.takes;
          // A szerver által beállított választásokat megtartjuk, ha a fájl nem ad meg mást.
          if (memScene) {
            s.keyframe ??= memScene.keyframe;
            s.approvedVideo ??= memScene.approvedVideo;
          }
          if (mem) {
            const memIds = new Set(mem.map((t) => t.id));
            s.takes = [...mem, ...(s.takes ?? []).filter((t) => !memIds.has(t.id))];
          } else {
            s.takes ??= [];
          }
        }
        this.scenes = fresh;
        this.lastScenesWrite = sm;
        changed = true;
        console.log("[store] scenes.json kívülről módosult — újratöltve");
      }
      const pm = fs.statSync(this.p("project.json")).mtimeMs;
      if (pm > this.lastProjectWrite + 1) {
        this.project = withDefaults(JSON.parse(await fsp.readFile(this.p("project.json"), "utf8")));
        this.lastProjectWrite = pm;
        changed = true;
      }
    } catch (e) {
      console.warn("[store] újratöltés sikertelen (hibás JSON?):", (e as Error).message);
    }
    return changed;
  }

  save(): Promise<void> {
    this.saveChain = this.saveChain.then(async () => {
      // Mentés előtt beolvassuk az esetleges külső módosítást, hogy ne írjuk felül.
      await this.reloadIfChanged();
      await writeAtomic(this.p("scenes.json"), JSON.stringify(this.scenes, null, 2) + "\n");
      this.lastScenesWrite = fs.statSync(this.p("scenes.json")).mtimeMs;
      await writeAtomic(this.p("project.json"), JSON.stringify(this.project, null, 2) + "\n");
      this.lastProjectWrite = fs.statSync(this.p("project.json")).mtimeMs;
    });
    return this.saveChain;
  }

  scene(id: string): Scene {
    const s = this.scenes.find((x) => x.id === id);
    if (!s) throw new HttpError(404, `Nincs ilyen jelenet: ${id}`);
    return s;
  }

  findTake(takeId: string) {
    for (const scene of this.scenes) {
      const take = scene.takes.find((t) => t.id === takeId);
      if (take) return { scene, take };
    }
    return undefined;
  }

  refs(): string[] {
    return fs
      .readdirSync(this.p("refs"))
      .filter((f) => /\.(jpe?g|png|webp)$/i.test(f))
      .sort();
  }

  exports(): string[] {
    return fs
      .readdirSync(this.p("exports"))
      .filter((f) => f.endsWith(".mp4"))
      .sort()
      .reverse();
  }

  spentUsd() {
    const video = this.scenes.flatMap((s) => s.takes).filter((t) => t.status === "done").reduce((a, t) => a + t.estCostUsd, 0);
    return video + (this.project.audioSpentUsd ?? 0);
  }

  pendingUsd() {
    return this.scenes
      .flatMap((s) => s.takes)
      .filter((t) => t.status === "queued" || t.status === "running")
      .reduce((a, t) => a + t.estCostUsd, 0);
  }

  async logCost(entry: Record<string, unknown>) {
    await fsp.appendFile(this.p("costs.jsonl"), JSON.stringify({ ts: new Date().toISOString(), ...entry }) + "\n");
  }
}

export const DEFAULT_EDIT_PREFIX =
  "Keep the exact same camera angle, framing and composition, and keep every object (the broken CRT monitor, the branches, bushes, railway, wall and buildings) in its exact position and shape, photorealistic. Apply the following change to the whole scene, not only to the monitor:";

function withDefaults(p: Project): Project {
  p.defaultEditModel ??= "flux-kontext-pro";
  p.titleCard = { ...DEFAULT_TITLE, ...(p.titleCard ?? {}) };
  p.editPrefix ??= DEFAULT_EDIT_PREFIX;
  p.looks ??= {};
  return p;
}

async function writeAtomic(file: string, data: string) {
  const tmp = file + ".tmp";
  await fsp.writeFile(tmp, data, "utf8");
  try {
    await fsp.rename(tmp, file);
  } catch {
    // Windows: ha a célfájl épp nyitva van egy szerkesztőben, a rename elbukhat.
    await fsp.writeFile(file, data, "utf8");
    await fsp.rm(tmp, { force: true });
  }
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
