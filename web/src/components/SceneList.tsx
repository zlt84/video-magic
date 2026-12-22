import type { ProjectState, Scene } from "../../../shared/types.ts";
import { fileUrl } from "../api.ts";

interface Props {
  state: ProjectState;
  selected: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  onMove: (id: string, dir: -1 | 1) => void;
}

export function sceneStatus(s: Scene): { key: string; label: string } {
  if (s.takes.some((t) => t.status === "running" || t.status === "queued")) return { key: "busy", label: "generál…" };
  if (s.approvedVideo) return { key: "approved", label: "jóváhagyva" };
  if (s.takes.some((t) => t.kind === "video" && t.status === "done")) return { key: "review", label: "videó vár döntésre" };
  if (s.keyframe) return { key: "keyframe", label: "van kezdőkép" };
  return { key: "draft", label: "vázlat" };
}

export function SceneList({ state, selected, onSelect, onAdd, onMove }: Props) {
  let lastAct: string | undefined;
  return (
    <aside className="scenes">
      <div className="scenes-head">
        <span>Jelenetek</span>
        <button className="small" onClick={onAdd} title="Új jelenet a kijelölt után">
          + Új
        </button>
      </div>
      <div className="scenes-scroll">
        {state.scenes.map((s, i) => {
          const showAct = s.act && s.act !== lastAct;
          lastAct = s.act;
          const st = sceneStatus(s);
          return (
            <div key={s.id}>
              {showAct && <div className="act">{s.act}</div>}
              <div className={`scene-item ${selected === s.id ? "sel" : ""} ${s.excluded ? "excluded" : ""}`} onClick={() => onSelect(s.id)}>
                <div className="thumb">
                  {s.keyframe ? <img src={fileUrl(state.project.id, s.keyframe)} alt="" loading="lazy" /> : <span>{i + 1}</span>}
                </div>
                <div className="scene-meta">
                  <div className="scene-title">
                    <span className="sid">{s.id}</span> {s.title}
                  </div>
                  <div className="scene-sub">
                    <span className={`dot ${st.key}`} /> {st.label} · {s.duration}s
                  </div>
                </div>
                <div className="reorder" onClick={(e) => e.stopPropagation()}>
                  <button className="ghost tiny" onClick={() => onMove(s.id, -1)} disabled={i === 0}>
                    ▲
                  </button>
                  <button className="ghost tiny" onClick={() => onMove(s.id, 1)} disabled={i === state.scenes.length - 1}>
                    ▼
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </aside>
  );
}
