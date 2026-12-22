import { useState } from "react";
import type { Project, ProjectState, TitleCard } from "../../../shared/types.ts";
import { api } from "../api.ts";

interface Props {
  state: ProjectState;
  act: (fn: () => Promise<unknown>, okMsg?: string) => Promise<void>;
  onClose: () => void;
}

export function Settings({ state, act, onClose }: Props) {
  const [p, setP] = useState<Project>(state.project);
  const [looksText, setLooksText] = useState(JSON.stringify(state.project.looks, null, 2));
  const [err, setErr] = useState<string | null>(null);
  const tc: TitleCard = p.titleCard ?? { enabled: true, text: "", subtitle: "", start: 5.5, duration: 7, fadeOut: 2 };
  const setTc = (patch: Partial<TitleCard>) => setP({ ...p, titleCard: { ...tc, ...patch } });

  const save = async () => {
    let looks: Record<string, string>;
    try {
      looks = JSON.parse(looksText);
    } catch {
      setErr("A looks mező nem érvényes JSON.");
      return;
    }
    await act(() => api.updateProject({ ...p, looks }), "Beállítások mentve");
    onClose();
  };

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-body settings" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>Projekt beállítások</span>
          <button className="ghost" onClick={onClose}>✕</button>
        </div>
        <label>
          Cím
          <input value={p.title} onChange={(e) => setP({ ...p, title: e.target.value })} />
        </label>
        <div className="row three">
          <label>
            Keret (USD)
            <input type="number" min={0} step={1} value={p.budgetUsd} onChange={(e) => setP({ ...p, budgetUsd: Number(e.target.value) })} />
          </label>
          <label>
            Alap képmodell
            <select value={p.defaultImageModel} onChange={(e) => setP({ ...p, defaultImageModel: e.target.value })}>
              {state.models.filter((m) => m.kind === "image").map((m) => (
                <option key={m.id} value={m.id}>{m.label} — {m.priceHint}</option>
              ))}
            </select>
          </label>
          <label>
            Alap videómodell
            <select value={p.defaultVideoModel} onChange={(e) => setP({ ...p, defaultVideoModel: e.target.value })}>
              {state.models.filter((m) => m.kind === "video").map((m) => (
                <option key={m.id} value={m.id}>{m.label} — {m.priceHint}</option>
              ))}
            </select>
          </label>
        </div>
        <label>
          Hangulatok (looks) — a jelenet képpromptja után fűződnek
          <textarea rows={9} value={looksText} onChange={(e) => setLooksText(e.target.value)} className="mono" />
        </label>
        <div className="intro-field">
          <label>
            Intro videó — minden durva vágás elejére kerül (teljes útvonal a gépen)
            <input
              className="mono"
              placeholder='pl. F:\Videók\intro.mp4'
              value={p.intro ?? ""}
              onChange={(e) => setP({ ...p, intro: e.target.value })}
            />
          </label>
          <label className="check">
            <input type="checkbox" checked={p.useIntro !== false} onChange={(e) => setP({ ...p, useIntro: e.target.checked })} />
            Intro használata az exportban
          </label>
          {state.intro && p.intro === state.project.intro && (
            <div className={`hint ${state.intro.exists ? "ok" : "bad"}`}>
              {state.intro.exists
                ? `✓ megvan · ${state.intro.duration?.toFixed(1) ?? "?"} mp · ${state.intro.hasAudio ? "hanggal" : "hang nélkül"}`
                : "✗ nem található ezen az útvonalon"}
            </div>
          )}
        </div>
        <div className="intro-field">
          <label className="check">
            <input type="checkbox" checked={tc.enabled} onChange={(e) => setTc({ enabled: e.target.checked })} />
            Animált főcím a durva vágásban (CRT-felvillanással)
          </label>
          <div className="row two">
            <label>
              Cím
              <input value={tc.text} onChange={(e) => setTc({ text: e.target.value })} />
            </label>
            <label>
              Alcím
              <input value={tc.subtitle ?? ""} onChange={(e) => setTc({ subtitle: e.target.value })} />
            </label>
          </div>
          <div className="row three">
            <label>
              Megjelenik (mp az intro után)
              <input type="number" min={0} step={0.5} value={tc.start} onChange={(e) => setTc({ start: Number(e.target.value) })} />
            </label>
            <label>
              Teljes hossz (mp)
              <input type="number" min={1} step={0.5} value={tc.duration} onChange={(e) => setTc({ duration: Number(e.target.value) })} />
            </label>
            <label>
              Elhalványulás (mp)
              <input type="number" min={0} step={0.5} value={tc.fadeOut} onChange={(e) => setTc({ fadeOut: Number(e.target.value) })} />
            </label>
          </div>
        </div>
        <label>
          Mindig hozzáfűzött szöveg
          <input value={p.globalImageSuffix ?? ""} onChange={(e) => setP({ ...p, globalImageSuffix: e.target.value })} />
        </label>
        <div className="providers-detail">
          {Object.entries(state.providers).map(([k, v]) => (
            <div key={k}>
              <b>{k}</b>: {v.detail}
            </div>
          ))}
        </div>
        {err && <div className="err">{err}</div>}
        <div className="modal-actions">
          <button className="ghost" onClick={onClose}>Mégse</button>
          <button onClick={save}>Mentés</button>
        </div>
      </div>
    </div>
  );
}
