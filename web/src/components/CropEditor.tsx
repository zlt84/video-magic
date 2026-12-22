import { useEffect, useRef, useState } from "react";
import type { Crop } from "../../../shared/types.ts";
import { fileUrl } from "../api.ts";

interface Props {
  pid: string;
  refs: string[];
  initial?: Crop;
  /** a kimenet aránya (magasság / szélesség), pl. 9/16 */
  aspect: number;
  onCrop: (c: Crop) => void;
}

/**
 * 16:9-es keret egy valódi fotón: húzással mozgatod, a csúszkával nagyítasz.
 * Ugyanarról a fotóról több beállítás is kivágható (totál, közeli, szuperközeli).
 */
export function CropEditor({ pid, refs, initial, aspect, onCrop }: Props) {
  const [ref, setRef] = useState(initial?.ref ?? refs[0] ?? "");
  const [c, setC] = useState({ x: initial?.x ?? 0, y: initial?.y ?? 0, w: initial?.w ?? 1 });
  const [ratio, setRatio] = useState(1); // kép szélesség / magasság
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);

  useEffect(() => {
    if (initial) {
      setRef(initial.ref);
      setC({ x: initial.x, y: initial.y, w: initial.w });
    }
  }, [initial?.ref, initial?.x, initial?.y, initial?.w]);

  // A keret magassága a kép magasságához viszonyítva
  const hFrac = c.w * ratio * aspect;
  const maxW = Math.min(1, 1 / (ratio * aspect));
  const fit = (n: { x: number; y: number; w: number }) => {
    const w = Math.min(maxW, Math.max(0.15, n.w));
    const h = w * ratio * aspect;
    return { w, x: Math.min(1 - w, Math.max(0, n.x)), y: Math.min(1 - h, Math.max(0, n.y)) };
  };

  const onDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { sx: e.clientX, sy: e.clientY, ox: c.x, oy: c.y };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current || !box.current) return;
    const r = box.current.getBoundingClientRect();
    setC((prev) => fit({ ...prev, x: drag.current!.ox + (e.clientX - drag.current!.sx) / r.width, y: drag.current!.oy + (e.clientY - drag.current!.sy) / r.height }));
  };
  const onUp = () => (drag.current = null);

  const zoom = (w: number) => {
    // a keret közepe maradjon a helyén
    const cx = c.x + c.w / 2;
    const cy = c.y + hFrac / 2;
    const nw = Math.min(maxW, Math.max(0.15, w));
    const nh = nw * ratio * aspect;
    setC(fit({ w: nw, x: cx - nw / 2, y: cy - nh / 2 }));
  };

  if (!refs.length) return <div className="hint">Nincs még referenciafotó — tölts fel egyet bal oldalt.</div>;

  return (
    <div className="crop">
      <div className="crop-refs">
        {refs.map((r) => (
          <img key={r} src={fileUrl(pid, `refs/${r}`)} className={r === ref ? "on" : ""} onClick={() => setRef(r)} title={r} alt={r} />
        ))}
      </div>
      <div className="crop-stage">
        <div className="crop-box" ref={box}>
          <img
            src={fileUrl(pid, `refs/${ref}`)}
            alt={ref}
            draggable={false}
            onLoad={(e) => {
              const im = e.currentTarget;
              setRatio(im.naturalWidth / im.naturalHeight);
            }}
          />
          <div
            className="crop-rect"
            style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%`, width: `${c.w * 100}%`, height: `${hFrac * 100}%` }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
          >
            <span className="thirds" />
          </div>
        </div>
      </div>
      <div className="crop-controls">
        <span>Totál</span>
        <input type="range" min={0.15} max={maxW} step={0.005} value={Math.min(c.w, maxW)} onChange={(e) => zoom(Number(e.target.value))} style={{ direction: "rtl" }} />
        <span>Közeli</span>
        <button onClick={() => onCrop({ ref, ...fit(c) })}>Kivágás → kezdőkép</button>
      </div>
    </div>
  );
}
