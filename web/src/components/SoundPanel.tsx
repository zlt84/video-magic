import { useState } from "react";
import type { ProjectState, Scene, SfxCue } from "../../../shared/types.ts";
import { api, fileUrl, usd } from "../api.ts";

type Act = (fn: () => Promise<unknown>, okMsg?: string) => Promise<void>;

/** A jelenet hangeffektjei: hozzáadás a hang/ mappából, hangerő/időzítés, új hang generálása (ElevenLabs). */
export function SoundPanel({ state, scene, act }: { state: ProjectState; scene: Scene; act: Act }) {
  const pid = state.project.id;
  const cues = scene.sfx ?? [];
  const files = state.audioFiles ?? [];
  const [prompt, setPrompt] = useState("");
  const [dur, setDur] = useState(scene.duration);
  const [loop, setLoop] = useState(false);
  const [busy, setBusy] = useState(false);

  const save = (next: SfxCue[]) => act(() => api.updateScene(scene.id, { sfx: next }));
  const upd = (i: number, p: Partial<SfxCue>) => save(cues.map((c, k) => (k === i ? { ...c, ...p } : c)));

  const gen = async () => {
    setBusy(true);
    try {
      await act(async () => {
        const r = await api.generateAudio({ kind: "sfx", prompt, duration: dur, loop, name: `${scene.id}-${prompt.split(/\s+/).slice(0, 3).join("-")}` });
        await api.updateScene(scene.id, { sfx: [...cues, { file: r.file, offset: 0, volume: 0.8, fill: loop, fadeIn: 0.3, fadeOut: 0.5 }] });
      }, "Hang kész");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="step">
      <div className="step-title">
        <b>♪</b> Hangeffektek <span>ElevenLabs · $0.002/mp</span>
      </div>
      {cues.map((c, i) => (
        <div key={i} className="sfx-row">
          <audio controls preload="none" src={fileUrl(pid, `hang/${c.file}`)} />
          <code title={c.file}>{c.file}</code>
          <label>kezd <input type="number" step={0.1} min={0} value={c.offset} onChange={(e) => upd(i, { offset: +e.target.value })} />s</label>
          <label>hangerő <input type="number" step={0.05} min={0} max={3} value={c.volume} onChange={(e) => upd(i, { volume: +e.target.value })} /></label>
          <label><input type="checkbox" checked={!!c.fill} onChange={(e) => upd(i, { fill: e.target.checked })} /> ismétlés</label>
          <button className="ghost small danger" onClick={() => save(cues.filter((_, k) => k !== i))}>✕</button>
        </div>
      ))}
      <div className="sfx-row">
        <select value="" onChange={(e) => e.target.value && save([...cues, { file: e.target.value, offset: 0, volume: 0.8, fadeIn: 0.3, fadeOut: 0.5 }])}>
          <option value="">+ meglévő hang a hang/ mappából…</option>
          {files.map((f) => (
            <option key={f} value={f}>{f}</option>
          ))}
        </select>
      </div>
      <div className="sfx-row">
        <input style={{ flex: 1 }} placeholder="Új hang leírása angolul (pl. gentle winter wind through dry bushes)" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <input type="number" min={0.5} max={30} step={0.5} value={dur} onChange={(e) => setDur(+e.target.value)} style={{ width: 60 }} />s
        <label><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> loop</label>
        <button disabled={!prompt.trim() || busy} onClick={gen}>{busy ? "…" : "Generálás"} <em>{usd(Math.min(30, dur) * 0.002)}</em></button>
      </div>
    </div>
  );
}
