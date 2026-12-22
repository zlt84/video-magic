import fsp from "node:fs/promises";
import path from "node:path";
import type { ProviderId, Scene, Take } from "../shared/types.ts";
import { estimateUsd, getModel, pickDuration } from "./models.ts";
import { comfyProvider } from "./providers/comfy.ts";
import { falProvider } from "./providers/fal.ts";
import { localProvider } from "./providers/local.ts";
import { mockProvider } from "./providers/mock.ts";
import type { Provider } from "./providers/types.ts";
import { HttpError, type ProjectStore } from "./store.ts";

export const PROVIDERS: Record<ProviderId, Provider> = {
  local: localProvider,
  fal: falProvider,
  comfy: comfyProvider,
  mock: mockProvider,
};

/** A végső prompt: jelenet prompt + look stílus + globális kiegészítés. */
export function buildImagePrompt(store: ProjectStore, scene: Scene) {
  const parts = [scene.imagePrompt.trim()];
  if (scene.look && store.project.looks[scene.look]) parts.push(store.project.looks[scene.look]);
  if (store.project.globalImageSuffix) parts.push(store.project.globalImageSuffix);
  return parts.filter(Boolean).join(" ");
}

/** Szerkesztő prompt: „ne változtass semmit, csak…” + a jelenet módosítása. A look itt NEM fűződik hozzá (a színezés Resolve-ban lesz). */
export function buildEditPrompt(store: ProjectStore, scene: Scene) {
  return [store.project.editPrefix?.trim(), scene.editPrompt?.trim()].filter(Boolean).join(" ");
}

export class JobQueue {
  private queue: string[] = [];
  private running = 0;

  constructor(
    private store: ProjectStore,
    private concurrency: number,
  ) {}

  /** Szerver induláskor: a félbemaradt take-ek hibásra állítása. */
  recoverInterrupted() {
    let n = 0;
    for (const t of this.store.scenes.flatMap((s) => s.takes)) {
      if (t.status === "queued" || t.status === "running") {
        t.status = "failed";
        t.error = "Megszakadt (a szerver újraindult)";
        n++;
      }
    }
    if (n) void this.store.save();
  }

  /** Új take(ek) létrehozása és sorba állítása, költségkeret-ellenőrzéssel. */
  async enqueue(sceneId: string, kind: "image" | "video", opts: { model?: string; count?: number; mode?: "edit" | "generate" }) {
    const { store } = this;
    const scene = store.scene(sceneId);
    const mode = kind === "image" ? opts.mode ?? "generate" : undefined;
    const modelId =
      opts.model ??
      (kind === "video"
        ? scene.videoModel ?? store.project.defaultVideoModel
        : mode === "edit"
          ? scene.editModel ?? store.project.defaultEditModel
          : scene.imageModel ?? store.project.defaultImageModel);
    const model = getModel(modelId);
    if (model.kind !== kind) throw new HttpError(400, `A(z) ${model.label} nem ${kind === "image" ? "kép" : "videó"}modell.`);
    const count = Math.min(Math.max(opts.count ?? 1, 1), 4);

    let prompt: string;
    let sourceImage: string | undefined;
    let duration = scene.duration;
    if (mode === "edit") {
      if (!scene.keyframe) throw new HttpError(400, "Előbb legyen kezdőkép (fotó kivágás), azt módosítja az AI.");
      if (!scene.editPrompt?.trim()) throw new HttpError(400, "Írd be, mit módosítson az AI (módosítás prompt).");
      if (!model.supportsRefs) throw new HttpError(400, "Ez a modell nem tud meglévő képet módosítani.");
      prompt = buildEditPrompt(store, scene);
      sourceImage = scene.keyframe;
    } else if (kind === "image") {
      prompt = buildImagePrompt(store, scene);
    } else {
      if (!scene.keyframe) throw new HttpError(400, "Előbb válassz kezdőképet (kép-take vagy referencia).");
      prompt = scene.videoPrompt.trim();
      sourceImage = scene.keyframe;
      duration = pickDuration(model, scene.duration);
    }

    const est = estimateUsd(model, duration) * count;
    const projected = store.spentUsd() + store.pendingUsd() + est;
    if (projected > store.project.budgetUsd + 1e-9) {
      throw new HttpError(402, `Túllépné a keretet: $${projected.toFixed(2)} > $${store.project.budgetUsd.toFixed(2)}. Emeld a keretet a beállításokban.`);
    }
    const providerStatus = await PROVIDERS[model.provider].status();
    if (!providerStatus.available) throw new HttpError(503, `${model.provider}: ${providerStatus.detail}`);

    const takes: Take[] = [];
    for (let i = 0; i < count; i++) {
      const take: Take = {
        id: crypto.randomUUID().slice(0, 8),
        kind,
        mode,
        model: model.id,
        prompt,
        status: "queued",
        sourceImage,
        estCostUsd: estimateUsd(model, duration),
        createdAt: new Date().toISOString(),
      };
      scene.takes.unshift(take);
      takes.push(take);
      this.queue.push(take.id);
    }
    await store.save();
    this.pump();
    return takes;
  }

  private pump() {
    while (this.running < this.concurrency && this.queue.length) {
      const id = this.queue.shift()!;
      this.running++;
      void this.execute(id).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async execute(takeId: string) {
    const { store } = this;
    const found = store.findTake(takeId);
    if (!found || found.take.status !== "queued") return;
    const { scene, take } = found;
    const model = getModel(take.model);
    const provider = PROVIDERS[model.provider];
    take.status = "running";
    await store.save();

    const dir = store.p("outputs", scene.id);
    await fsp.mkdir(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    const base = path.join(dir, `${stamp}_${take.kind}_${model.id}_${take.id}`);
    const { width, height } = store.project;

    try {
      let outAbs: string;
      if (take.kind === "image" && take.mode === "edit") {
        // Szerkesztés: elsőként a kezdőkép; a jelenet referenciái NEM mennek, csak a kifejezetten megadott editRefs (pl. a monitor típusfotója).
        const extra = (scene.editRefs ?? []).map((r) => store.p("refs", r));
        outAbs = await provider.image({ model, prompt: take.prompt, refPaths: [store.p(take.sourceImage!), ...extra], outBase: base, width, height, edit: true });
      } else if (take.kind === "image") {
        const refPaths = model.supportsRefs ? scene.refs.map((r) => store.p("refs", r)) : [];
        outAbs = await provider.image({ model, prompt: take.prompt, refPaths, outBase: base, width, height });
      } else {
        outAbs = await provider.video({
          model,
          prompt: take.prompt,
          negativePrompt: scene.negativePrompt,
          startImage: store.p(take.sourceImage!),
          duration: pickDuration(model, scene.duration),
          outPath: base + ".mp4",
          width,
          height,
        });
      }
      // A take közben törölhették vagy a scenes.json-t kívülről újratöltötték — újra megkeressük.
      const cur = store.findTake(takeId)?.take ?? take;
      cur.status = "done";
      cur.file = path.relative(store.dir, outAbs).split(path.sep).join("/");
      cur.finishedAt = new Date().toISOString();
      await store.logCost({ takeId, scene: scene.id, model: model.id, usd: cur.estCostUsd });
      // Ha még nincs kezdőkép, az első kész kép legyen az.
      const curScene = store.findTake(takeId)?.scene ?? scene;
      if (cur.kind === "image" && !curScene.keyframe) curScene.keyframe = cur.file;
    } catch (e) {
      const cur = store.findTake(takeId)?.take ?? take;
      cur.status = "failed";
      cur.error = (e as Error).message;
      cur.finishedAt = new Date().toISOString();
      console.error(`[job ${takeId}]`, cur.error);
    }
    await store.save();
  }
}
