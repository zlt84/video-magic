import { SoundPanel } from "./SoundPanel.tsx";
import { useEffect, useRef, useState } from "react";
import { estimateUsd, pickDuration, type ProjectState, type Scene, type Take } from "../../../shared/types.ts";
import { api, fileUrl, usd } from "../api.ts";
import { CropEditor } from "./CropEditor.tsx";

interface Props {
  state: ProjectState;
  scene: Scene;
  act: (fn: () => Promise<unknown>, okMsg?: string) => Promise<void>;
  onDeleted: () => void;
}

type Draft = Pick<Scene, "act" | "title" | "duration" | "look" | "editPrompt" | "imagePrompt" | "videoPrompt" | "negativePrompt" | "audio" | "notes">;
const DRAFT_KEYS: (keyof Draft)[] = ["act", "title", "duration", "look", "editPrompt", "imagePrompt", "videoPrompt", "negativePrompt", "audio", "notes"];

function toDraft(s: Scene): Draft {
  return Object.fromEntries(DRAFT_KEYS.map((k) => [k, s[k] ?? (k === "duration" ? 5 : "")])) as Draft;
}

export function SceneEditor({ state, scene, act, onDeleted }: Props) {
  const pid = state.project.id;
  const [draft, setDraftState] = useState<Draft>(() => toDraft(scene));
  const draftRef = useRef(draft);
  const setDraft = (d: Draft) => {
    draftRef.current = d;
    setDraftState(d);
  };
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [count, setCount] = useState(1);
  const [editCount, setEditCount] = useState(2);
  const [showGen, setShowGen] = useState(!scene.crop);
  const [preview, setPreview] = useState<string | null>(null);

  // Külső változás (pl. Claude Code átírta a scenes.json-t): ha nincs helyi szerkesztés, átvesszük.
  useEffect(() => {
    if (!dirty.current) setDraft(toDraft(scene));
  }, [scene]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => {
    dirty.current = true;
    setDraft({ ...draftRef.current, [k]: v });
    clearTimeout(timer.current);
    timer.current = setTimeout(() => flush(), 700);
  };

  const flush = async () => {
    clearTimeout(timer.current);
    if (!dirty.current) return;
    dirty.current = false;
    await act(() => api.updateScene(scene.id, draftRef.current));
  };

  const patch = (p: Partial<Scene>) => act(() => api.updateScene(scene.id, p));

  const imageModels = state.models.filter((m) => m.kind === "image");
  const editModels = imageModels.filter((m) => m.supportsRefs);
  const editModelId = scene.editModel ?? state.project.defaultEditModel;
  const editModel = editModels.find((m) => m.id === editModelId);
  const videoModels = state.models.filter((m) => m.kind === "video");
  const imgModelId = scene.imageModel ?? state.project.defaultImageModel;
  const vidModelId = scene.videoModel ?? state.project.defaultVideoModel;
  const imgModel = imageModels.find((m) => m.id === imgModelId);
  const vidModel = videoModels.find((m) => m.id === vidModelId);
  const vidDur = vidModel ? pickDuration(vidModel, draft.duration) : draft.duration;

  const images = scene.takes.filter((t) => t.kind === "image");
  const videos = scene.takes.filter((t) => t.kind === "video");

  const generate = async (kind: "image" | "video") => {
    await flush();
    await act(() => api.generate(scene.id, kind, { count: kind === "image" ? count : 1, mode: "generate" }), kind === "image" ? `${count} kép sorba állítva` : "Videó sorba állítva");
  };
  const edit = async () => {
    await flush();
    await act(() => api.generate(scene.id, "image", { count: editCount, mode: "edit" }), `${editCount} módosítás sorba állítva`);
  };

  const toggleRef = (r: string) => {
    const refs = scene.refs.includes(r) ? scene.refs.filter((x) => x !== r) : [...scene.refs, r];
    void patch({ refs });
  };

  return (
    <section className="editor">
      <div className="editor-col form">
        <div className="row">
          <input className="title-input" value={draft.title} onChange={(e) => set("title", e.target.value)} onBlur={() => flush()} />
        </div>
        <div className="row three">
          <label>
            Blokk
            <input value={draft.act ?? ""} onChange={(e) => set("act", e.target.value)} onBlur={() => flush()} />
          </label>
          <label>
            Hossz (mp)
            <input type="number" min={1} max={20} step={0.5} value={draft.duration} onChange={(e) => set("duration", Number(e.target.value))} onBlur={() => flush()} />
          </label>
          <label title="A jelenet megmarad, csak nem kerül bele a vágásba">
            Vágásban
            <input type="checkbox" checked={!scene.excluded} onChange={(e) => act(() => api.updateScene(scene.id, { excluded: !e.target.checked }))} />
          </label>
          <label>
            Hangulat (look)
            <select value={draft.look ?? ""} onChange={(e) => set("look", e.target.value)}>
              <option value="">— nincs —</option>
              {Object.keys(state.project.looks).map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>

        {(!scene.crop || showGen) && (
          <>
        <div className="field">
          <div className="field-head">
            <span>Referenciaképek a teljes generáláshoz</span>
            <label className="upload small">
              + Feltöltés
              <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && act(() => api.uploadRefs(e.target.files!), "Feltöltve")} />
            </label>
          </div>
          <div className="refs">
            {state.refs.map((r) => (
              <div key={r} className={`ref ${scene.refs.includes(r) ? "on" : ""}`} title={r}>
                <img src={fileUrl(pid, `refs/${r}`)} alt={r} loading="lazy" onClick={() => toggleRef(r)} />
                <button className="ghost tiny ref-kf" title="Legyen ez a kezdőkép" onClick={() => patch({ keyframe: `refs/${r}` })}>
                  ⤴
                </button>
              </div>
            ))}
          </div>
          <div className="hint">Kattintás: be/ki a képgeneráláshoz · ⤴: közvetlenül kezdőképnek</div>
        </div>

        <label className="field">
          <div className="field-head">
            <span>Képprompt — teljes AI generálás (csak fotó nélküli jelenethez)</span>
            <button
              className="ghost tiny"
              onClick={async (e) => {
                e.preventDefault();
                await flush();
                const r = await api.promptPreview(scene.id);
                setPreview(`MÓDOSÍTÁS:\n${r.editPrompt || "—"}\n\nTELJES GENERÁLÁS:\n${r.prompt}`);
              }}
            >
              teljes prompt
            </button>
          </div>
          <textarea rows={6} value={draft.imagePrompt} onChange={(e) => set("imagePrompt", e.target.value)} onBlur={() => flush()} />
        </label>
        {preview && (
          <div className="preview" onClick={() => setPreview(null)}>
            {preview}
          </div>
        )}

          </>
        )}

        <label className="field">
          <span>Mozgás / kamera prompt (videó)</span>
          <textarea rows={4} value={draft.videoPrompt} onChange={(e) => set("videoPrompt", e.target.value)} onBlur={() => flush()} />
        </label>

        <label className="field">
          <span>Negatív prompt</span>
          <input value={draft.negativePrompt ?? ""} onChange={(e) => set("negativePrompt", e.target.value)} onBlur={() => flush()} />
        </label>

        <div className="row two">
          <label className="field">
            <span>Hang / zene</span>
            <textarea rows={3} value={draft.audio ?? ""} onChange={(e) => set("audio", e.target.value)} onBlur={() => flush()} />
          </label>
          <label className="field">
            <span>Jegyzet (utómunka)</span>
            <textarea rows={3} value={draft.notes ?? ""} onChange={(e) => set("notes", e.target.value)} onBlur={() => flush()} />
          </label>
        </div>

        <div className="danger-row">
          <button
            className="ghost danger small"
            onClick={() => {
              if (confirm(`Törlöd a(z) ${scene.id} jelenetet? (a generált fájlok megmaradnak az outputs mappában)`)) void act(() => api.deleteScene(scene.id)).then(onDeleted);
            }}
          >
            Jelenet törlése
          </button>
        </div>
      </div>

      <div className="editor-col takes-col">
        <div className="step">
          <div className="step-title">
            <b>1</b> Fotó kivágás <span>ingyenes · AI nélkül</span>
            <label className="upload small" style={{ marginLeft: "auto" }}>
              + Fotó feltöltése
              <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && act(() => api.uploadRefs(e.target.files!), "Feltöltve")} />
            </label>
          </div>
          <CropEditor
            pid={pid}
            refs={state.refs}
            initial={scene.crop}
            aspect={state.project.height / state.project.width}
            onCrop={(c) => act(() => api.crop(scene.id, c), "Kivágás kész — ez a kezdőkép")}
          />
        </div>

        <div className="keyframe">
          {scene.keyframe ? (
            <img src={fileUrl(pid, scene.keyframe)} alt="kezdőkép" />
          ) : (
            <div className="keyframe-empty">Még nincs kezdőkép — vágj ki egyet a fotóból</div>
          )}
          <span className="badge">KEZDŐKÉP</span>
          {scene.keyframe && (
            <button
              className="ghost tiny kf-save"
              title="A kezdőkép bekerül a referenciafotók közé, így más jelenetek is ebből vághatnak / módosíthatnak"
              onClick={() => act(async () => {
                const r = await api.keyframeToRef(scene.id);
                return r;
              }, "Elmentve referenciaként")}
            >
              ⤓ mentés referenciaként
            </button>
          )}
        </div>

        <div className="step">
          <div className="step-title"><b>2</b> Minimális módosítás a kezdőképen <span>opcionális · a fotó többi része marad</span></div>
          <textarea
            rows={2}
            placeholder="pl. Cover everything with a thin layer of fresh snow. Make it night."
            value={draft.editPrompt ?? ""}
            onChange={(e) => set("editPrompt", e.target.value)}
            onBlur={() => flush()}
          />
          <div className="gen-row">
            <select value={editModelId} onChange={(e) => patch({ editModel: e.target.value })}>
              {editModels.map((m) => (
                <option key={m.id} value={m.id} disabled={!state.providers[m.provider].available}>
                  {m.label}
                </option>
              ))}
            </select>
            <div className="seg">
              {[1, 2, 4].map((n) => (
                <button key={n} className={editCount === n ? "on" : ""} onClick={() => setEditCount(n)}>×{n}</button>
              ))}
            </div>
            <button onClick={edit} disabled={!scene.keyframe || !draft.editPrompt?.trim()}>
              Módosítás {editModel && <em>{usd(estimateUsd(editModel) * editCount)}</em>}
            </button>
          </div>
          <div className="hint">Mindig az aktuális kezdőképet módosítja — a jó eredményt kezdőképnek választva tovább lehet láncolni.</div>
        </div>

        <div className="step">
          <div className="step-title"><b>3</b> Animálás <span>a kezdőkép az első képkocka</span></div>
          <div className="gen-row">
            <select value={vidModelId} onChange={(e) => patch({ videoModel: e.target.value })}>
              {videoModels.map((m) => (
                <option key={m.id} value={m.id} disabled={!state.providers[m.provider].available}>
                  {m.label}
                </option>
              ))}
            </select>
            <button onClick={() => generate("video")} disabled={!scene.keyframe}>
              Animálás ({vidDur} mp) {vidModel && <em>{usd(estimateUsd(vidModel, vidDur))}</em>}
            </button>
          </div>
        </div>

        <div className="step muted">
          <div className="step-title clickable" onClick={() => setShowGen(!showGen)}>
            {showGen ? "▾" : "▸"} Teljes AI generálás <span>fotó nélküli jelenetekhez (pl. emlékek)</span>
          </div>
          {showGen && (
            <div className="gen-row">
              <select value={imgModelId} onChange={(e) => patch({ imageModel: e.target.value })}>
                {imageModels.map((m) => (
                  <option key={m.id} value={m.id} disabled={!state.providers[m.provider].available}>
                    {m.label}
                  </option>
                ))}
              </select>
              <div className="seg">
                {[1, 2, 4].map((n) => (
                  <button key={n} className={count === n ? "on" : ""} onClick={() => setCount(n)}>×{n}</button>
                ))}
              </div>
              <button onClick={() => generate("image")}>Generálás {imgModel && <em>{usd(estimateUsd(imgModel) * count)}</em>}</button>
            </div>
          )}
        </div>

        <SoundPanel state={state} scene={scene} act={act} />

        <TakeSection title="Videók" takes={videos} scene={scene} pid={pid} act={act} />
        <TakeSection title="Képek" takes={images} scene={scene} pid={pid} act={act} />
      </div>
    </section>
  );
}

function TakeSection({ title, takes, scene, pid, act }: { title: string; takes: Take[]; scene: Scene; pid: string; act: Props["act"] }) {
  if (!takes.length) return null;
  return (
    <div className="take-section">
      <div className="section-title">
        {title} <span>{takes.length}</span>
      </div>
      <div className="takes">
        {takes.map((t) => (
          <TakeCard key={t.id} take={t} scene={scene} pid={pid} act={act} />
        ))}
      </div>
    </div>
  );
}

function TakeCard({ take: t, scene, pid, act }: { take: Take; scene: Scene; pid: string; act: Props["act"] }) {
  const isKey = t.kind === "image" && t.file === scene.keyframe;
  const isApproved = t.kind === "video" && scene.approvedVideo === t.id;
  return (
    <div className={`take ${t.status} ${isKey || isApproved ? "chosen" : ""}`}>
      <div className="take-media">
        {t.status === "done" && t.file ? (
          t.kind === "image" ? (
            <img src={fileUrl(pid, t.file)} alt="" loading="lazy" onClick={() => act(() => api.updateScene(scene.id, { keyframe: t.file }))} title="Kattints: legyen ez a kezdőkép" />
          ) : (
            <video src={fileUrl(pid, t.file)} controls loop muted preload="metadata" />
          )
        ) : t.status === "failed" ? (
          <div className="take-error" title={t.error}>
            ⚠ {t.error}
          </div>
        ) : (
          <div className="take-wait">
            <span className="spinner" /> {t.status === "queued" ? "sorban áll" : "generál…"}
          </div>
        )}
        {(isKey || isApproved) && <span className="badge">{isKey ? "KEZDŐKÉP" : "JÓVÁHAGYVA"}</span>}
      </div>
      <div className="take-foot">
        <span className="take-model" title={t.prompt}>
          {t.mode === "crop" ? "📷 fotó" : t.mode === "edit" ? `✎ ${t.model}` : t.model} · {usd(t.estCostUsd)}
        </span>
        <span className="take-actions">
          {t.kind === "video" && t.status === "done" && (
            <button className="tiny" onClick={() => act(() => api.updateScene(scene.id, { approvedVideo: isApproved ? null : t.id } as unknown as Partial<Scene>))}>
              {isApproved ? "visszavon" : "✓ jóváhagy"}
            </button>
          )}
          {t.status !== "running" && (
            <button className="ghost tiny" title="Take törlése (a fájl az outputs/_trash-be kerül)" onClick={() => act(() => api.deleteTake(t.id))}>
              🗑
            </button>
          )}
        </span>
      </div>
    </div>
  );
}
