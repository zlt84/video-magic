import { useCallback, useEffect, useMemo, useState } from "react";
import type { ProjectState } from "../../shared/types.ts";
import { api, fileUrl } from "./api.ts";
import { Header } from "./components/Header.tsx";
import { SceneEditor } from "./components/SceneEditor.tsx";
import { SceneList } from "./components/SceneList.tsx";
import { Settings } from "./components/Settings.tsx";
import { Timeline } from "./components/Timeline.tsx";

export function App() {
  const [state, setState] = useState<ProjectState | null>(null);
  const [selected, setSelected] = useState<string | null>(() => location.hash.slice(1) || null);
  const [toast, setToast] = useState<{ msg: string; kind: "error" | "info" } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [player, setPlayer] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setState(await api.state());
    } catch (e) {
      setToast({ msg: `A szerver nem érhető el: ${(e as Error).message}`, kind: "error" });
    }
  }, []);

  const busy = useMemo(() => state?.scenes.some((s) => s.takes.some((t) => t.status === "queued" || t.status === "running")) ?? false, [state]);

  // Futó generálásnál sűrűbben, egyébként ritkábban kérdezünk (a külső scenes.json szerkesztés miatt is).
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, busy ? 2000 : 5000);
    return () => clearInterval(t);
  }, [refresh, busy]);

  useEffect(() => {
    if (!state) return;
    if (!selected || !state.scenes.some((s) => s.id === selected)) setSelected(state.scenes[0]?.id ?? null);
  }, [state, selected]);

  useEffect(() => {
    if (selected) history.replaceState(null, "", `#${selected}`);
  }, [selected]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.kind === "error" ? 8000 : 3500);
    return () => clearTimeout(t);
  }, [toast]);

  /** Művelet futtatása hibakezeléssel és frissítéssel */
  const act = useCallback(
    async (fn: () => Promise<unknown>, okMsg?: string) => {
      try {
        await fn();
        if (okMsg) setToast({ msg: okMsg, kind: "info" });
      } catch (e) {
        setToast({ msg: (e as Error).message, kind: "error" });
      }
      await refresh();
    },
    [refresh],
  );

  if (!state) return <div className="boot">▌ video-magic indul…</div>;
  const scene = state.scenes.find((s) => s.id === selected) ?? null;

  const doExport = async () => {
    setExporting(true);
    await act(async () => {
      const r = await api.exportCut(true);
      setPlayer(r.file);
    }, "Durva vágás elkészült");
    setExporting(false);
  };

  return (
    <div className="app">
      <Header
        state={state}
        busy={busy}
        exporting={exporting}
        onExport={doExport}
        onSettings={() => setShowSettings(true)}
        onPlay={(f) => setPlayer(f)}
      />
      <div className="main">
        <SceneList
          state={state}
          selected={selected}
          onSelect={setSelected}
          onAdd={() => act(async () => setSelected((await api.addScene(selected ?? undefined)).id))}
          onMove={(id, dir) =>
            act(async () => {
              const ids = state.scenes.map((s) => s.id);
              const i = ids.indexOf(id);
              const j = i + dir;
              if (j < 0 || j >= ids.length) return;
              [ids[i], ids[j]] = [ids[j], ids[i]];
              await api.reorder(ids);
            })
          }
        />
        {scene ? (
          <SceneEditor key={scene.id} state={state} scene={scene} act={act} onDeleted={() => setSelected(null)} />
        ) : (
          <div className="empty">Nincs még jelenet. Adj hozzá egyet bal oldalt.</div>
        )}
      </div>
      <Timeline state={state} selected={selected} onSelect={setSelected} />

      {showSettings && <Settings state={state} act={act} onClose={() => setShowSettings(false)} />}

      {player && (
        <div className="modal" onClick={() => setPlayer(null)}>
          <div className="modal-body player" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>{player}</span>
              <button className="ghost" onClick={() => setPlayer(null)}>✕</button>
            </div>
            <video src={fileUrl(state.project.id, `exports/${player}`)} controls autoPlay />
          </div>
        </div>
      )}

      {toast && <div className={`toast ${toast.kind}`}>{toast.msg}</div>}
    </div>
  );
}
