import type { ProjectState } from "../../../shared/types.ts";
import { usd } from "../api.ts";

interface Props {
  state: ProjectState;
  busy: boolean;
  exporting: boolean;
  onExport: () => void;
  onSettings: () => void;
  onPlay: (file: string) => void;
}

export function Header({ state, busy, exporting, onExport, onSettings, onPlay }: Props) {
  const { project, spentUsd, pendingUsd, providers } = state;
  const pct = Math.min(100, (spentUsd / Math.max(project.budgetUsd, 0.01)) * 100);
  const pendPct = Math.min(100 - pct, (pendingUsd / Math.max(project.budgetUsd, 0.01)) * 100);
  const totalSec = state.scenes.reduce((a, s) => a + s.duration, 0);
  const approved = state.scenes.filter((s) => s.approvedVideo).length;
  const introOn = !!project.intro && project.useIntro !== false;

  return (
    <header className="header">
      <div className="brand">
        <span className={`led ${busy ? "busy" : ""}`} />
        <div>
          <div className="title">{project.title}</div>
          <div className="sub">
            {state.scenes.length} jelenet · {fmtTime(totalSec)} · {approved}/{state.scenes.length} jóváhagyva
            {project.titleCard?.enabled && project.titleCard.text && <span title="Animált főcím az exportban"> · főcím ✓</span>}
            {introOn && (
              <span className={state.intro?.exists ? "intro-ok" : "intro-bad"} title={project.intro}>
                {" "}· intro {state.intro?.exists ? `✓ ${state.intro.duration?.toFixed(1) ?? ""} mp` : "✗ hiányzik"}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="budget" title={`Elköltve ${usd(spentUsd)}, folyamatban ${usd(pendingUsd)}, keret ${usd(project.budgetUsd)}`}>
        <div className="budget-label">
          <span>Keret</span>
          <span>
            <b>{usd(spentUsd)}</b>
            {pendingUsd > 0 && <em> +{usd(pendingUsd)}</em>} / {usd(project.budgetUsd)}
          </span>
        </div>
        <div className="bar">
          <div className="bar-spent" style={{ width: `${pct}%` }} />
          <div className="bar-pending" style={{ width: `${pendPct}%` }} />
        </div>
      </div>

      <div className="providers">
        {Object.entries(providers).map(([k, v]) => (
          <span key={k} className={`chip ${v.available ? "ok" : "off"}`} title={v.detail}>
            {k}
          </span>
        ))}
      </div>

      <div className="header-actions">
        {state.exports[0] && (
          <button className="ghost" onClick={() => onPlay(state.exports[0])} title={state.exports[0]}>
            ▶ Utolsó vágás
          </button>
        )}
        <button onClick={onExport} disabled={exporting}>
          {exporting ? "Vágás készül…" : "⬇ Durva vágás"}
        </button>
        <button className="ghost" onClick={onSettings} title="Beállítások">
          ⚙
        </button>
      </div>
    </header>
  );
}

export function fmtTime(sec: number) {
  return `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
}
