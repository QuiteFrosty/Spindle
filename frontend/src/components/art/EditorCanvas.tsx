// The editing surface: each layer is a Konva node whose drawing is done by the
// same DrawOps the PDF uses (via CanvasPainter), so what you see is what prints.
// Konva supplies hit-testing, dragging, and the resize/rotate handles.
import type Konva from "konva";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Group, Layer as KLayer, Line, Shape, Stage, Transformer } from "react-konva";
import { docClip, drawOps, layoutLayer, defaultBlend, type DrawOp } from "../../lib/art/layout";
import { CanvasPainter } from "../../lib/art/painter";
import { toPath2D } from "../../lib/art/paths";
import { SAFE_MM } from "../../lib/art/specs";
import type { ArtContext, CanvasDoc, Layer } from "../../lib/art/types";

interface Props {
  doc: CanvasDoc;
  ctx: ArtContext;
  tick: number; // bumps when images finish loading
  selectedId: string | null;
  guides: boolean;
  zoom: number; // 1 = fit
  onSelect: (id: string | null) => void;
  onChange: (id: string, patch: Partial<Layer>) => void;
  onEditText?: (id: string) => void;
}

const PAD_PX = 28;

type Snap = { v: number[]; h: number[] };

function native(c: Konva.Context): CanvasRenderingContext2D {
  return (c as unknown as { _context: CanvasRenderingContext2D })._context;
}

export default function EditorCanvas({ doc, ctx, tick, selectedId, guides, zoom, onSelect, onChange, onEditText }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });
  const [snapLines, setSnapLines] = useState<Snap>({ v: [], h: [] });
  const nodes = useRef(new Map<string, Konva.Group>());
  const tr = useRef<Konva.Transformer>(null);

  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const b = doc.bleedMm;
  const fullW = doc.widthMm + 2 * b;
  const fullH = doc.heightMm + 2 * b;
  const fit = Math.max(0.5, Math.min((box.w - 2 * PAD_PX) / fullW, (box.h - 2 * PAD_PX) / fullH));
  const scale = fit * zoom;
  const stageW = Math.max(box.w, fullW * scale + 2 * PAD_PX);
  const stageH = Math.max(box.h, fullH * scale + 2 * PAD_PX);
  const ox = (stageW - fullW * scale) / 2 + b * scale;
  const oy = (stageH - fullH * scale) / 2 + b * scale;

  const layouts = useMemo(() => {
    const m = new Map<string, { ops: DrawOp[]; w: number; h: number }>();
    for (const l of doc.layers) if (l.visible) m.set(l.id, layoutLayer(l, ctx, { mode: "screen" }));
    return m;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.layers, ctx, tick]);

  const selected = doc.layers.find((l) => l.id === selectedId) ?? null;

  useEffect(() => {
    const t = tr.current;
    if (!t) return;
    const n = selected && !selected.locked && selected.visible ? nodes.current.get(selected.id) : undefined;
    t.nodes(n ? [n] : []);
    t.getLayer()?.batchDraw();
  }, [selected, layouts]);

  const snapTargets = useMemo(() => {
    const W = doc.widthMm;
    const H = doc.heightMm;
    const v = [0, W / 2, W, -b, W + b];
    const h = [0, H / 2, H, -b, H + b];
    if (doc.kind !== "disc") {
      v.push(SAFE_MM, W - SAFE_MM);
      h.push(SAFE_MM, H - SAFE_MM);
    }
    if (doc.kind === "back" && doc.spineMm) v.push(doc.spineMm, W - doc.spineMm);
    if (doc.kind === "booklet") v.push(W / 2, W / 2 - SAFE_MM, W / 2 + SAFE_MM);
    return { v, h };
  }, [doc.widthMm, doc.heightMm, doc.kind, doc.spineMm, b]);

  const clip = useMemo(() => {
    const c = docClip(doc);
    return { p: toPath2D(c.path), rule: (c.evenOdd ? "evenodd" : "nonzero") as CanvasFillRule };
  }, [doc]);

  function dragMove(l: Layer, node: Konva.Group, w: number, h: number) {
    const thr = 6 / scale;
    const t = (node.rotation() * Math.PI) / 180;
    const hw = (Math.abs(Math.cos(t)) * w + Math.abs(Math.sin(t)) * h) / 2;
    const hh = (Math.abs(Math.sin(t)) * w + Math.abs(Math.cos(t)) * h) / 2;
    const others = doc.layers.filter((o) => o.id !== l.id && o.visible && o.type !== "texture");
    const vt = [...snapTargets.v, ...others.flatMap((o) => [o.x, o.x + o.w / 2, o.x + o.w])];
    const ht = [...snapTargets.h, ...others.flatMap((o) => { const oh = layouts.get(o.id)?.h ?? o.h; return [o.y, o.y + oh / 2, o.y + oh]; })];
    const best = (c: number, half: number, targets: number[]) => {
      let d = Infinity;
      let line: number | null = null;
      for (const edge of [c - half, c, c + half]) for (const tgt of targets) {
        const dd = tgt - edge;
        if (Math.abs(dd) < Math.abs(d) && Math.abs(dd) <= thr) { d = dd; line = tgt; }
      }
      return { d: line === null ? 0 : d, line };
    };
    const sx = best(node.x(), hw, vt);
    const sy = best(node.y(), hh, ht);
    node.x(node.x() + sx.d);
    node.y(node.y() + sy.d);
    setSnapLines({ v: sx.line === null ? [] : [sx.line], h: sy.line === null ? [] : [sy.line] });
  }

  function transformEnd(l: Layer, node: Konva.Group, w: number, h: number) {
    const sx = Math.abs(node.scaleX());
    const sy = Math.abs(node.scaleY());
    node.scale({ x: 1, y: 1 });
    const anchor = tr.current?.getActiveAnchor() ?? "";
    const corner = /^(top|bottom)-(left|right)$/.test(anchor);
    let nw = Math.max(2, w * sx);
    let nh = Math.max(2, h * sy);
    const patch: Partial<Layer> = { rotation: Math.round(node.rotation() * 10) / 10 };
    if (l.type === "text") {
      if (corner) {
        (patch as Partial<typeof l>).sizePt = Math.max(3, Math.round(l.sizePt * sy * 10) / 10);
        nw = w * sy;
      }
      nh = h * (corner ? sy : 1);
    }
    Object.assign(patch, { x: node.x() - nw / 2, y: node.y() - nh / 2, w: nw, h: nh });
    onChange(l.id, patch);
  }

  return (
    <div ref={wrap} className="absolute inset-0 overflow-auto" style={{ background: "repeating-conic-gradient(#191919 0 25%, #1d1d1d 0 50%) 0 0/20px 20px" }}>
      <Stage
        width={stageW}
        height={stageH}
        onMouseDown={(e) => {
          if (e.target === e.target.getStage() || e.target.name() === "bg") onSelect(null);
        }}
        onTouchStart={(e) => {
          if (e.target === e.target.getStage() || e.target.name() === "bg") onSelect(null);
        }}
      >
        <KLayer>
          <Group x={ox} y={oy} scaleX={scale} scaleY={scale}>
            {/* paper shadow */}
            <Shape
              listening={false}
              sceneFunc={(c) => {
                const g = native(c);
                g.save();
                g.shadowColor = "rgba(0,0,0,0.55)";
                g.shadowBlur = 24;
                g.shadowOffsetY = 6;
                g.fillStyle = doc.background;
                g.fill(clip.p, clip.rule);
                g.restore();
              }}
            />
            <Group clipFunc={() => [clip.p, clip.rule] as unknown as void}>
              <Shape
                name="bg"
                sceneFunc={(c) => {
                  const g = native(c);
                  g.fillStyle = doc.background;
                  g.fill(clip.p, clip.rule);
                }}
                hitFunc={(c, s) => {
                  c.beginPath();
                  c.rect(-b, -b, fullW, fullH);
                  c.closePath();
                  c.fillStrokeShape(s);
                }}
              />
              {doc.layers.map((l) => {
                const lay = layouts.get(l.id);
                if (!lay) return null;
                const { w, h, ops } = lay;
                const listening = !l.locked && l.type !== "texture";
                return (
                  <Group
                    key={l.id}
                    ref={(n) => {
                      if (n) nodes.current.set(l.id, n);
                      else nodes.current.delete(l.id);
                    }}
                    x={l.x + w / 2}
                    y={l.y + h / 2}
                    offsetX={w / 2}
                    offsetY={h / 2}
                    rotation={l.rotation}
                    listening={listening}
                    draggable={listening}
                    onMouseDown={() => onSelect(l.id)}
                    onTouchStart={() => onSelect(l.id)}
                    onDblClick={() => onEditText?.(l.id)}
                    onDragMove={(e) => dragMove(l, e.currentTarget as Konva.Group, w, h)}
                    onDragEnd={(e) => {
                      setSnapLines({ v: [], h: [] });
                      const n = e.currentTarget as Konva.Group;
                      onChange(l.id, { x: n.x() - w / 2, y: n.y() - h / 2 });
                    }}
                    onTransformEnd={(e) => transformEnd(l, e.currentTarget as Konva.Group, w, h)}
                  >
                    <Shape
                      width={w}
                      height={h}
                      sceneFunc={(c) => {
                        const p = new CanvasPainter(native(c));
                        p.save();
                        if (l.opacity < 1) p.multiplyAlpha(l.opacity);
                        p.setBlend(defaultBlend(l));
                        drawOps(p, ops);
                        p.restore();
                      }}
                      hitFunc={(c, s) => {
                        c.beginPath();
                        c.rect(0, 0, w, h);
                        c.closePath();
                        c.fillStrokeShape(s);
                      }}
                    />
                  </Group>
                );
              })}
            </Group>
            {guides && <Guides doc={doc} scale={scale} />}
            {snapLines.v.map((x) => (
              <Line key={`v${x}`} listening={false} points={[x, -b - 4, x, doc.heightMm + b + 4]} stroke="#ff3ea5" strokeWidth={1 / scale} />
            ))}
            {snapLines.h.map((y) => (
              <Line key={`h${y}`} listening={false} points={[-b - 4, y, doc.widthMm + b + 4, y]} stroke="#ff3ea5" strokeWidth={1 / scale} />
            ))}
            <Transformer
              ref={tr}
              rotateEnabled
              rotationSnaps={[0, 45, 90, 135, 180, 225, 270, 315]}
              rotationSnapTolerance={4}
              keepRatio={false}
              ignoreStroke
              borderStroke="#ff7a3d"
              anchorStroke="#ff7a3d"
              anchorFill="#1a1a1a"
              anchorSize={9}
              enabledAnchors={
                selected?.type === "text"
                  ? ["top-left", "top-right", "bottom-left", "bottom-right", "middle-left", "middle-right"]
                  : undefined
              }
              boundBoxFunc={(oldB, newB) => (Math.abs(newB.width) < 8 || Math.abs(newB.height) < 8 ? oldB : newB)}
            />
          </Group>
        </KLayer>
      </Stage>
    </div>
  );
}

/** Trim line, bleed shading, safe margin, folds and the disc's printable ring. */
function Guides({ doc, scale }: { doc: CanvasDoc; scale: number }) {
  return (
    <Shape
      listening={false}
      sceneFunc={(c) => {
        const g = native(c);
        const px = 1 / scale;
        const W = doc.widthMm;
        const H = doc.heightMm;
        const b = doc.bleedMm;
        g.save();
        if (doc.kind === "disc") {
          const cx = W / 2;
          const ro = (doc.discOuterMm ?? 118) / 2;
          const ri = (doc.discInnerMm ?? 41) / 2;
          g.lineWidth = px;
          g.strokeStyle = "rgba(80,200,255,0.9)";
          for (const r of [ro, ri]) {
            g.beginPath();
            g.arc(cx, cx, r, 0, Math.PI * 2);
            g.stroke();
          }
          g.setLineDash([4 * px, 4 * px]);
          g.strokeStyle = "rgba(255,255,255,0.35)";
          for (const r of [60, 7.5]) {
            g.beginPath();
            g.arc(cx, cx, r, 0, Math.PI * 2);
            g.stroke();
          }
        } else {
          // bleed: printed but trimmed off
          g.fillStyle = "rgba(255,70,70,0.16)";
          g.beginPath();
          g.rect(-b, -b, W + 2 * b, H + 2 * b);
          g.rect(0, 0, W, H);
          g.fill("evenodd");
          g.lineWidth = px;
          g.strokeStyle = "rgba(80,200,255,0.95)";
          g.strokeRect(0, 0, W, H);
          g.setLineDash([4 * px, 3 * px]);
          g.strokeStyle = "rgba(80,200,255,0.5)";
          if (doc.kind === "back") {
            const s = doc.spineMm ?? 6.5;
            g.strokeRect(s + 1.5, SAFE_MM, W - 2 * s - 3, H - 2 * SAFE_MM);
            g.strokeStyle = "rgba(245,140,20,0.95)";
            for (const x of [s, W - s]) {
              g.beginPath();
              g.moveTo(x, -b);
              g.lineTo(x, H + b);
              g.stroke();
            }
          } else {
            g.strokeRect(SAFE_MM, SAFE_MM, W - 2 * SAFE_MM, H - 2 * SAFE_MM);
          }
          if (doc.kind === "booklet") {
            g.strokeStyle = "rgba(245,140,20,0.95)";
            g.beginPath();
            g.moveTo(W / 2, -b);
            g.lineTo(W / 2, H + b);
            g.stroke();
          }
        }
        g.restore();
      }}
    />
  );
}
