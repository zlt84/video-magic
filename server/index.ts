import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import multer from "multer";
import type { ProjectState, Scene } from "../shared/types.ts";
import { exportRoughCut } from "./export.ts";
import { probe } from "./ffmpeg.ts";
import { generateAudio, listAudio } from "./audio.ts";
import { JobQueue, PROVIDERS, buildEditPrompt, buildImagePrompt } from "./jobs.ts";
import { cropToKeyframe } from "./photo.ts";
import { getModel, publicModels } from "./models.ts";
import { HttpError, PROJECTS_DIR, ProjectStore, ROOT } from "./store.ts";

const PORT = Number(process.env.PORT ?? 5174);
const projectId = process.env.PROJECT ?? "one-last-boot";

const store = new ProjectStore(projectId);
await store.load();
const jobs = new JobQueue(store, Number(process.env.CONCURRENCY ?? 2));
jobs.recoverInterrupted();

const app = express();
app.use(express.json({ limit: "2mb" }));
// Módosító kérések előtt felvesszük az esetleges külső scenes.json szerkesztést.
app.use("/api", async (req, _res, next) => {
  if (req.method !== "GET") await store.reloadIfChanged();
  next();
});

// Generált fájlok, referenciák, exportok kiszolgálása
app.use("/files", express.static(PROJECTS_DIR, { fallthrough: false }));

async function state(): Promise<ProjectState> {
  await store.reloadIfChanged();
  const entries = await Promise.all(
    (Object.keys(PROVIDERS) as (keyof typeof PROVIDERS)[]).map(async (k) => [k, await PROVIDERS[k].status()] as const),
  );
  return {
    project: store.project,
    scenes: store.scenes,
    refs: store.refs(),
    models: publicModels(),
    providers: Object.fromEntries(entries) as ProjectState["providers"],
    spentUsd: store.spentUsd(),
    pendingUsd: store.pendingUsd(),
    exports: store.exports(),
    audioFiles: listAudio(store),
    intro: await introState(),
  };
}

// Az intro állapotát gyorsítótárazzuk (útvonal + mtime), hogy ne futtassunk ffmpeg-et minden lekérésnél.
let introCache: { key: string; value: ProjectState["intro"] } | undefined;
async function introState(): Promise<ProjectState["intro"]> {
  const { intro } = store.project;
  if (!intro) return undefined;
  const abs = path.isAbsolute(intro) ? intro : path.join(store.dir, intro);
  if (!fs.existsSync(abs)) return { exists: false };
  const key = `${abs}:${fs.statSync(abs).mtimeMs}`;
  if (introCache?.key !== key) {
    const info = await probe(abs).catch(() => ({ duration: undefined, hasAudio: false }));
    introCache = { key, value: { exists: true, duration: info.duration, hasAudio: info.hasAudio } };
  }
  return introCache.value;
}

app.get("/api/state", async (_req, res) => {
  res.json(await state());
});

// --- Projekt beállítások ---
app.put("/api/project", async (req, res) => {
  const allowed = ["title", "budgetUsd", "defaultImageModel", "defaultEditModel", "defaultVideoModel", "editPrefix", "intro", "useIntro", "titleCard", "music", "musicTracks", "ambience", "looks", "globalImageSuffix", "fps", "width", "height"] as const;
  if (typeof req.body.intro === "string") req.body.intro = req.body.intro.trim().replace(/^"(.*)"$/, "$1"); // idézőjelek nélkül
  for (const k of allowed) if (k in req.body) (store.project as unknown as Record<string, unknown>)[k] = req.body[k];
  await store.save();
  res.json(await state());
});

// --- Jelenetek ---
app.post("/api/scenes", async (req, res) => {
  const after: string | undefined = req.body.after;
  const n = store.scenes.length + 1;
  const scene: Scene = {
    id: uniqueSceneId(),
    title: req.body.title ?? `Új jelenet ${n}`,
    duration: 5,
    look: "present",
    refs: [],
    imagePrompt: "",
    videoPrompt: "",
    takes: [],
  };
  const idx = after ? store.scenes.findIndex((s) => s.id === after) : -1;
  store.scenes.splice(idx >= 0 ? idx + 1 : store.scenes.length, 0, scene);
  await store.save();
  res.json(scene);
});

app.put("/api/scenes/:id", async (req, res) => {
  const scene = store.scene(req.params.id);
  const editable = ["act", "title", "duration", "look", "refs", "crop", "editPrompt", "imagePrompt", "videoPrompt", "negativePrompt", "imageModel", "editModel", "videoModel", "keyframe", "approvedVideo", "audio", "sfx", "editRefs", "excluded", "notes"] as const;
  for (const k of editable) if (k in req.body) (scene as unknown as Record<string, unknown>)[k] =
      req.body[k] === null || (req.body[k] === "" && /Model$|^keyframe$|^approvedVideo$/.test(k)) ? undefined : req.body[k];
  if (req.body.imageModel) getModel(req.body.imageModel);
  if (req.body.videoModel) getModel(req.body.videoModel);
  if (req.body.editModel) getModel(req.body.editModel);
  await store.save();
  res.json(scene);
});

app.delete("/api/scenes/:id", async (req, res) => {
  const scene = store.scene(req.params.id);
  if (scene.takes.some((t) => t.status === "running" || t.status === "queued")) throw new HttpError(409, "Fut még generálás ebben a jelenetben.");
  store.scenes = store.scenes.filter((s) => s.id !== scene.id);
  await store.save();
  res.json({ ok: true });
});

app.post("/api/scenes/reorder", async (req, res) => {
  const ids: string[] = req.body.ids;
  const byId = new Map(store.scenes.map((s) => [s.id, s]));
  if (ids.length !== store.scenes.length || ids.some((id) => !byId.has(id))) throw new HttpError(400, "Hibás sorrend.");
  store.scenes = ids.map((id) => byId.get(id)!);
  await store.save();
  res.json({ ok: true });
});

app.get("/api/scenes/:id/prompt-preview", (req, res) => {
  const scene = store.scene(req.params.id);
  res.json({ prompt: buildImagePrompt(store, scene), editPrompt: buildEditPrompt(store, scene) });
});

// --- Fotó kivágás → kezdőkép (ingyenes, AI nélkül) ---
app.post("/api/scenes/:id/crop", async (req, res) => {
  const scene = store.scene(req.params.id);
  res.json(await cropToKeyframe(store, scene, req.body));
});

// A kezdőkép elmentése referenciaként, hogy más jelenetek is ebből dolgozzanak (pl. „alaplemez” a hozzáadott géppel)
app.post("/api/scenes/:id/keyframe-to-ref", async (req, res) => {
  const scene = store.scene(req.params.id);
  if (!scene.keyframe) throw new HttpError(400, "Nincs kezdőkép.");
  const name = safeName(`${scene.id}-${path.parse(scene.keyframe).name.split("_").slice(-1)[0]}${path.extname(scene.keyframe)}`);
  fs.copyFileSync(store.p(scene.keyframe), store.p("refs", name));
  res.json({ ref: name });
});

// Kívül (pl. ffmpeg-gel vagy Resolve-ban) készült videó felvétele take-ként — a fájlnak a projektmappában kell lennie
app.post("/api/scenes/:id/import-video", async (req, res) => {
  const scene = store.scene(req.params.id);
  const rel = String(req.body.file ?? "").replace(/\\/g, "/").replace(/^\/+/, "");
  const abs = path.resolve(store.dir, rel);
  if (!abs.startsWith(store.dir + path.sep) || !fs.existsSync(abs)) throw new HttpError(400, `Nincs ilyen fájl a projektben: ${rel}`);
  const take = {
    id: crypto.randomUUID().slice(0, 8),
    kind: "video" as const,
    model: String(req.body.label ?? "import"),
    prompt: String(req.body.note ?? "importált videó"),
    status: "done" as const,
    file: path.relative(store.dir, abs).split(path.sep).join("/"),
    estCostUsd: 0,
    createdAt: new Date().toISOString(),
    finishedAt: new Date().toISOString(),
  };
  scene.takes.unshift(take);
  if (req.body.approve) scene.approvedVideo = take.id;
  await store.save();
  res.json(take);
});

// --- Generálás ---
app.post("/api/scenes/:id/generate", async (req, res) => {
  const takes = await jobs.enqueue(req.params.id, req.body.kind, { model: req.body.model, count: req.body.count, mode: req.body.mode });
  res.json(takes);
});

app.put("/api/takes/:takeId", async (req, res) => {
  const found = store.findTake(req.params.takeId);
  if (!found) throw new HttpError(404, "Nincs ilyen take.");
  if ("note" in req.body) found.take.note = req.body.note;
  await store.save();
  res.json(found.take);
});

app.delete("/api/takes/:takeId", async (req, res) => {
  const found = store.findTake(req.params.takeId);
  if (!found) throw new HttpError(404, "Nincs ilyen take.");
  const { scene, take } = found;
  if (take.status === "running") throw new HttpError(409, "Futó generálást nem lehet törölni.");
  scene.takes = scene.takes.filter((t) => t.id !== take.id);
  if (scene.approvedVideo === take.id) scene.approvedVideo = undefined;
  if (take.file && scene.keyframe === take.file) scene.keyframe = undefined;
  // A fájlt nem töröljük, csak áthelyezzük a _trash mappába — visszahozható.
  if (take.file) {
    const src = store.p(take.file);
    const trash = store.p("outputs", "_trash");
    fs.mkdirSync(trash, { recursive: true });
    try {
      fs.renameSync(src, path.join(trash, path.basename(src)));
    } catch {
      /* már nincs meg */
    }
  }
  await store.save();
  res.json({ ok: true });
});

// --- Hang: generálás (ElevenLabs a fal.ai-on) ---
app.post("/api/audio/generate", async (req, res) => {
  res.json(await generateAudio(store, req.body));
});

// --- Referenciaképek ---
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, store.p("refs")),
    filename: (_req, file, cb) => cb(null, safeName(Buffer.from(file.originalname, "latin1").toString("utf8"))),
  }),
  fileFilter: (_req, file, cb) => cb(null, /^image\//.test(file.mimetype)),
  limits: { fileSize: 40 * 1024 * 1024 },
});
app.post("/api/refs", upload.array("files", 20), async (_req, res) => {
  res.json(await state());
});

// --- Export ---
app.post("/api/export", async (req, res) => {
  const result = await exportRoughCut(store, { stills: req.body?.stills !== false });
  res.json(result);
});

// --- Éles build kiszolgálása (npm run build után) ---
const dist = path.join(ROOT, "web", "dist");
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get(/^\/(?!api|files).*/, (_req, res) => res.sendFile(path.join(dist, "index.html")));
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : (err as { status?: number })?.status ?? 500;
  const message = err instanceof Error ? err.message : String(err);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: message });
});

app.listen(PORT, () => {
  console.log(`\n🎬 video-magic szerver: http://localhost:${PORT}  (projekt: ${projectId})`);
  console.log(`   Fejlesztéshez a felület: http://localhost:5173\n`);
});

function uniqueSceneId() {
  let i = store.scenes.length + 1;
  while (store.scenes.some((s) => s.id === `s${String(i).padStart(2, "0")}`)) i++;
  return `s${String(i).padStart(2, "0")}`;
}

function safeName(name: string) {
  const ext = path.extname(name).toLowerCase();
  const base = path
    .basename(name, path.extname(name))
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  let candidate = `${base || "ref"}${ext}`;
  let n = 2;
  while (fs.existsSync(store.p("refs", candidate))) candidate = `${base}-${n++}${ext}`;
  return candidate;
}
