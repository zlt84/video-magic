import type { ProjectState } from "../../../shared/types.ts";
import { fileUrl } from "../api.ts";
import { fmtTime } from "./Header.tsx";
import { sceneStatus } from "./SceneList.tsx";

interface Props {
  state: ProjectState;
  selected: string | null;
  onSelect: (id: string) => void;
}

export function Timeline({ state, selected, onSelect }: Props) {
  const total = state.scenes.reduce((a, s) => a + s.duration, 0) || 1;
  let t = 0;
  return (
    <footer className="timeline">
      <div className="tl-track">
        {state.scenes.map((s) => {
          const start = t;
          t += s.duration;
          const st = sceneStatus(s);
          return (
            <div
              key={s.id}
              className={`tl-clip ${st.key} ${selected === s.id ? "sel" : ""}`}
              style={{ flexGrow: s.duration, flexBasis: 0 }}
              onClick={() => onSelect(s.id)}
              title={`${s.id} · ${s.title} · ${fmtTime(start)}–${fmtTime(t)}`}
            >
              {s.keyframe && <img src={fileUrl(state.project.id, s.keyframe)} alt="" loading="lazy" />}
              <span className="tl-label">{s.id}</span>
            </div>
          );
        })}
      </div>
      <div className="tl-scale">
        <span>0:00</span>
        <span>{fmtTime(total / 2)}</span>
        <span>{fmtTime(total)}</span>
      </div>
    </footer>
  );
}
