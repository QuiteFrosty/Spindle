import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import EditorCanvas from "../components/art/EditorCanvas";
import ExportDialog from "../components/art/ExportDialog";
import LayersPanel from "../components/art/LayersPanel";
import Properties from "../components/art/Properties";
import TemplatePicker from "../components/art/TemplatePicker";
import { ColorField, Section } from "../components/art/controls";
import { Button, Modal, Segmented } from "../components/ui";
import { api } from "../lib/api";
import { cloneLayer, newLayer } from "../lib/art/factory";
import { loadFonts } from "../lib/art/fonts";
import { loadImage, onImageLoaded, preloadImages } from "../lib/art/images";
import { renderDocToCanvas } from "../lib/art/layout";
import { extractPalette, suggestPairs } from "../lib/art/palette";
import { buildTemplate, defaultBooklet, type TemplateInput } from "../lib/art/templates";
import type { ArtProject, CanvasDoc, ImageSrc, Layer, LayerType, SurfaceKind } from "../lib/art/types";
import { checkDoc } from "../lib/art/warnings";
import { artContext, artSources as getArtSources, useDisc } from "../store/disc";
import { useLibrary } from "../store/library";
import { toast } from "../store/toast";

const CasePreview = lazy(() => import("../components/art/CasePreview"));

const SURFACES: { value: SurfaceKind; label: string; title: string }[] = [
  { value: "front", label: "Front", title: "Front cover insert, 120 × 120 mm" },
  { value: "back", label: "Back + spines", title: "Back tray card, 151 × 118 mm with two 6.5 mm spines" },
  { value: "booklet", label: "Booklet", title: "Optional folded booklet, inside spread 240 × 120 mm" },
  { value: "disc", label: "Disc", title: "Printable disc face (inkjet-printable CD-R or a label)" },
];

const ADD: { type: LayerType; label: string; title: string }[] = [
  { type: "text", label: "Text", title: "Add text. Tokens like {title} fill themselves in." },
  { type: "image", label: "Image", title: "Add a picture: album art or your own upload" },
  { type: "tracklist", label: "Track list", title: "Add an automatic track list" },
  { type: "shape", label: "Shape", title: "Rectangle, ellipse, tape, sticker label…" },
  { type: "texture", label: "Texture", title: "Grain, paper, scratches, coffee ring, light leak…" },
];

const FALLBACK_PALETTE = ["#e4572e", "#f3a712", "#29335c", "#f4efe4", "#1b1b1b"];

async function paletteFrom(sourceId: string | undefined): Promise<string[]> {
  if (!sourceId) return [];
  try {
    const img = await loadImage(`/api/library/${sourceId}/art`);
    return extractPalette(img, 6);
  } catch {
    return [];
  }
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

export default function ArtStudio() {
  const { disc, surface, selectedId, setSurface, select, setArt, updateDoc, updateLayer, undo, redo, past, future } = useDisc();
  const { byId } = useLibrary();
  const [fontsReady, setFontsReady] = useState(false);
  const [tick, setTick] = useState(0);
  const [guides, setGuides] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [modal, setModal] = useState<null | "templates" | "export" | "3d">(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const seeded = useRef(false);

  useEffect(() => {
    loadFonts().then(() => setFontsReady(true));
  }, []);
  useEffect(() => onImageLoaded(() => setTick((t) => t + 1)), []);

  // context changes only when the playlist or titles change, not on every art edit
  const ctxKey = disc ? JSON.stringify([disc.title, disc.subtitle, disc.performer, disc.notes, disc.createdAt, disc.tracks]) : "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ctx = useMemo(() => (disc ? artContext(disc, byId) : null), [ctxKey, byId]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const artSourceIds = useMemo(() => (disc ? getArtSources(disc, byId) : []), [ctxKey, byId]);
  const art = disc?.art ?? null;

  // First visit: build a design from the playlist so the user never starts from a blank page
  useEffect(() => {
    if (!disc || art || !fontsReady || seeded.current) return;
    seeded.current = true;
    (async () => {
      const palette = await paletteFrom(artSourceIds[0]);
      const built = buildTemplate(artSourceIds.length ? "minimal" : "handwritten", { artSources: artSourceIds, palette, trackCount: disc.tracks.length });
      if (!palette.length) built.palette = built.palette.length ? built.palette : FALLBACK_PALETTE;
      setArt(built);
    })();
  }, [disc, art, fontsReady, artSourceIds, setArt]);

  // Keep the shelf thumbnail in step with the front cover
  useEffect(() => {
    if (!art || !ctx || !disc || !fontsReady) return;
    const id = disc.id;
    const t = setTimeout(async () => {
      try {
        await preloadImages(art.front.layers.flatMap((l) => (l.type === "image" && l.src ? [l.src] : [])));
        const c = renderDocToCanvas(art.front, ctx, 3);
        const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
        if (!blob) return;
        const { thumbUrl } = await api.uploadThumb(id, blob);
        const cur = useDisc.getState().disc;
        if (cur?.id === id) useDisc.setState({ disc: { ...cur, thumbUrl } });
      } catch {
        /* thumbnails are best-effort */
      }
    }, 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [art?.front, ctx, fontsReady]);

  const doc: CanvasDoc | null = art ? (surface === "booklet" ? art.booklet : art[surface]) : null;
  const selected = doc?.layers.find((l) => l.id === selectedId) ?? null;
  const palette = art?.palette.length ? art.palette : FALLBACK_PALETTE;

  const setLayers = useCallback(
    (fn: (layers: Layer[]) => Layer[], coalesce?: string) => updateDoc(surface, (d) => ({ ...d, layers: fn(d.layers) }), coalesce),
    [surface, updateDoc],
  );

  const addLayer = (type: LayerType) => {
    if (!doc) return;
    const l = newLayer(type, doc, palette);
    if (l.type === "image" && artSourceIds[0]) l.src = { kind: "track-art", sourceId: artSourceIds[0] };
    if (l.type === "spine" && doc.layers.some((o) => o.type === "spine" && o.side === "left")) Object.assign(l, { side: "right", name: "Right spine", x: doc.widthMm - (doc.spineMm ?? 6.5) });
    setLayers((ls) => [...ls, l]);
    select(l.id);
  };

  const upload = async (file: File): Promise<ImageSrc | null> => {
    try {
      const r = await api.uploadAsset(file, file.name);
      return { kind: "asset", assetId: r.assetId };
    } catch (e) {
      toast.error(e);
      return null;
    }
  };

  const addImageFile = async (file: File) => {
    if (!doc) return;
    const src = await upload(file);
    if (!src) return;
    const l = newLayer("image", doc, palette);
    if (l.type === "image") l.src = src;
    setLayers((ls) => [...ls, l]);
    select(l.id);
  };

  const remove = (id: string) => {
    setLayers((ls) => ls.filter((l) => l.id !== id));
    select(null);
  };
  const duplicate = (id: string) => {
    const l = doc?.layers.find((o) => o.id === id);
    if (!l) return;
    const c = cloneLayer(l);
    setLayers((ls) => {
      const i = ls.findIndex((o) => o.id === id);
      return [...ls.slice(0, i + 1), c, ...ls.slice(i + 1)];
    });
    select(c.id);
  };
  const move = (id: string, dir: 1 | -1) =>
    setLayers((ls) => {
      const i = ls.findIndex((o) => o.id === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= ls.length) return ls;
      const out = [...ls];
      [out[i], out[j]] = [out[j], out[i]];
      return out;
    });

  // keyboard: undo/redo, delete, duplicate, nudge
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === "z") {
        if (isTyping(e)) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        if (isTyping(e)) return;
        e.preventDefault();
        redo();
        return;
      }
      if (isTyping(e) || !selected) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        remove(selected.id);
      } else if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicate(selected.id);
      } else if (e.key === "Escape") {
        select(null);
      } else if (e.key.startsWith("Arrow") && !selected.locked) {
        e.preventDefault();
        const d = e.shiftKey ? 5 : 0.5;
        const dx = e.key === "ArrowLeft" ? -d : e.key === "ArrowRight" ? d : 0;
        const dy = e.key === "ArrowUp" ? -d : e.key === "ArrowDown" ? d : 0;
        updateLayer(selected.id, { x: selected.x + dx, y: selected.y + dy }, `nudge:${selected.id}`);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const warnings = useMemo(() => (doc && ctx && fontsReady ? checkDoc(doc, ctx) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doc, ctx, fontsReady, tick]);

  const templateInput: TemplateInput = useMemo(() => {
    const heroLayer = art?.front.layers.find((l) => l.type === "image" && l.src);
    return {
      artSources: artSourceIds,
      palette: art?.palette ?? [],
      hero: heroLayer && heroLayer.type === "image" ? heroLayer.src : null,
      trackCount: disc?.tracks.length ?? 0,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [artSourceIds, art?.palette, art?.front, disc?.tracks.length]);

  if (!disc || !ctx) return null;
  if (!fontsReady || !art) return <div className="flex h-full items-center justify-center text-sm text-muted">Setting up the studio…</div>;

  const pickTemplate = (next: ArtProject) => {
    next.palette = art.palette.length ? art.palette : next.palette;
    if (art.booklet) next.booklet = defaultBooklet(next);
    setArt(next);
    select(null);
    toast.info("Template applied. Ctrl+Z to undo.");
  };

  const applyPair = (bg: string, fg: string) => {
    updateDoc(surface, (d) => ({
      ...d,
      background: bg,
      layers: d.layers.map((l) => (l.type === "text" || l.type === "spine" || l.type === "tracklist" ? ({ ...l, color: fg } as Layer) : l)),
    }));
  };

  const reExtract = async (sourceId: string) => {
    const p = await paletteFrom(sourceId);
    if (p.length) setArt({ ...art, palette: p });
  };

  return (
    <div className="grid h-full min-h-0 grid-cols-[230px_1fr_310px]">
      {/* ---------------- left: layers + surface */}
      <aside className="flex min-h-0 flex-col overflow-auto border-r border-line bg-panel/40">
        <Section title="Layers">
          <div className="-mx-3 -my-1">
            {doc ? (
              <LayersPanel
                layers={doc.layers}
                selectedId={selectedId}
                onSelect={select}
                onToggle={(id, key) => {
                  const l = doc.layers.find((o) => o.id === id);
                  if (l) updateLayer(id, { [key]: !l[key] } as Partial<Layer>);
                }}
                onMove={move}
                onDuplicate={duplicate}
                onDelete={remove}
              />
            ) : (
              <div className="px-3 text-xs text-faint">No booklet yet.</div>
            )}
          </div>
        </Section>
        <Section title="Palette" right={<span className="normal-case">{art.template !== "custom" ? art.template : ""}</span>}>
          <div className="flex flex-wrap gap-1">
            {palette.map((c, i) => (
              <span key={c + i} title={c} className="h-6 w-6 rounded border border-line" style={{ background: c }} />
            ))}
          </div>
          {artSourceIds.length > 0 && (
            <div>
              <div className="mb-1 text-[11px] text-faint">Take colours from:</div>
              <div className="flex flex-wrap gap-1">
                {artSourceIds.slice(0, 10).map((id) => (
                  <button key={id} onClick={() => reExtract(id)} title={byId[id]?.album ?? byId[id]?.title} className="h-7 w-7 overflow-hidden rounded border border-line hover:border-burn">
                    <img src={`/api/library/${id}/art`} alt="" className="h-full w-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          )}
          <div>
            <div className="mb-1 text-[11px] text-faint">Readable pairs (click to apply to this side):</div>
            <div className="flex flex-wrap gap-1">
              {suggestPairs(palette).map((s, i) => (
                <button
                  key={i}
                  onClick={() => applyPair(s.background, s.text)}
                  title={`Contrast ${s.ratio.toFixed(1)}:1`}
                  className="flex h-7 w-10 items-center justify-center rounded border border-line text-xs font-bold hover:border-burn"
                  style={{ background: s.background, color: s.text }}
                >
                  Aa
                </button>
              ))}
            </div>
          </div>
        </Section>
      </aside>

      {/* ---------------- centre: toolbar, canvas, warnings */}
      <section className="flex min-h-0 min-w-0 flex-col">
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
          <Segmented size="sm" value={surface} onChange={setSurface} options={SURFACES} />
          <span className="mx-1 h-5 w-px bg-line" />
          {doc &&
            ADD.map((a) => (
              <Button key={a.type} size="sm" variant="ghost" title={a.title} onClick={() => (a.type === "image" && !artSourceIds.length ? fileRef.current?.click() : addLayer(a.type))}>
                + {a.label}
              </Button>
            ))}
          {doc?.kind === "back" && (
            <Button size="sm" variant="ghost" onClick={() => addLayer("spine")} title="Add spine text">+ Spine</Button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) addImageFile(f);
            }}
          />
          <span className="flex-1" />
          <Button size="sm" variant="ghost" onClick={undo} disabled={!past.length} title="Undo (Ctrl+Z)">↶</Button>
          <Button size="sm" variant="ghost" onClick={redo} disabled={!future.length} title="Redo (Ctrl+Shift+Z)">↷</Button>
          <Button size="sm" variant={guides ? "subtle" : "ghost"} onClick={() => setGuides(!guides)} title="Trim, bleed, safe-margin and fold guides">Guides</Button>
          <div className="flex items-center gap-0.5">
            <Button size="sm" variant="ghost" onClick={() => setZoom(Math.max(0.5, zoom / 1.25))} title="Zoom out">−</Button>
            <button className="w-11 text-center font-mono text-xs text-muted hover:text-text" onClick={() => setZoom(1)} title="Fit">{Math.round(zoom * 100)}%</button>
            <Button size="sm" variant="ghost" onClick={() => setZoom(Math.min(6, zoom * 1.25))} title="Zoom in">+</Button>
          </div>
          <span className="mx-1 h-5 w-px bg-line" />
          <Button size="sm" onClick={() => setModal("templates")}>Templates</Button>
          <Button size="sm" onClick={() => setModal("3d")}>3D preview</Button>
          <Button size="sm" variant="primary" onClick={() => setModal("export")}>Print / PDF</Button>
        </div>

        <div
          className="relative min-h-0 flex-1"
          onDragOver={(e) => {
            if ([...e.dataTransfer.items].some((i) => i.type.startsWith("image/"))) e.preventDefault();
          }}
          onDrop={(e) => {
            const f = [...e.dataTransfer.files].find((x) => x.type.startsWith("image/"));
            if (f) {
              e.preventDefault();
              e.stopPropagation();
              addImageFile(f);
            }
          }}
        >
          {doc ? (
            <EditorCanvas
              doc={doc}
              ctx={ctx}
              tick={tick}
              selectedId={selectedId}
              guides={guides}
              zoom={zoom}
              onSelect={select}
              onChange={(id, patch) => updateLayer(id, patch, `canvas:${id}:${Date.now()}`)}
              onEditText={(id) => {
                select(id);
                setTimeout(() => textRef.current?.focus(), 30);
              }}
            />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-3 text-center text-sm text-muted">
              <div className="max-w-sm">A folded booklet goes in the front of the case instead of a single card: the outside is your front cover (plus a back page), the inside spread has room for liner notes.</div>
              <Button variant="primary" onClick={() => setArt({ ...art, booklet: defaultBooklet(art) })}>Add a booklet</Button>
            </div>
          )}
        </div>

        <div className="flex min-h-9 flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-3 py-1.5 text-xs">
          {doc && (
            <span className="font-mono text-faint">
              {doc.widthMm} × {doc.heightMm} mm{doc.bleedMm ? ` + ${doc.bleedMm} mm bleed` : ""}
            </span>
          )}
          {surface === "booklet" && art.booklet && (
            <button className="text-bad hover:underline" onClick={() => { setArt({ ...art, booklet: null }); select(null); }}>Remove booklet</button>
          )}
          {warnings.length === 0 ? (
            <span className="text-good">✓ Ready to print</span>
          ) : (
            warnings.slice(0, 4).map((w, i) => (
              <button key={i} className={`${w.level === "warn" ? "text-warn" : "text-muted"} hover:underline`} onClick={() => select(w.layerId)}>
                {w.level === "warn" ? "⚠" : "ⓘ"} {w.message}
              </button>
            ))
          )}
          {warnings.length > 4 && <span className="text-faint">+{warnings.length - 4} more</span>}
        </div>
      </section>

      {/* ---------------- right: properties */}
      <aside className="min-h-0 overflow-auto border-l border-line bg-panel/40">
        {selected && doc ? (
          <Properties
            key={selected.id}
            layer={selected}
            doc={doc}
            palette={palette}
            artSources={artSourceIds.map((id) => byId[id]).filter(Boolean)}
            onChange={(patch, coalesce) => updateLayer(selected.id, patch, coalesce ? `${selected.id}:${coalesce}` : undefined)}
            onUpload={upload}
            textRef={textRef}
          />
        ) : doc ? (
          <>
            <Section title={SURFACES.find((s) => s.value === surface)!.label}>
              <ColorField label="Background" value={doc.background} palette={palette} onChange={(v) => updateDoc(surface, (d) => ({ ...d, background: v ?? "#ffffff" }), "bg")} />
              <div className="text-[11px] leading-relaxed text-faint">
                {surface === "front" && "Front insert: 120 × 120 mm, trimmed. The red band is 3 mm bleed that gets cut off; keep text inside the dashed safe line."}
                {surface === "back" && "Back tray card: 151 × 118 mm. The orange lines are the spine folds; text along them goes on spine layers."}
                {surface === "booklet" && "Booklet inside spread: 240 × 120 mm, folded in the middle (orange line)."}
                {surface === "disc" && "Disc face: printable between the blue rings (118 mm outer, 41 mm hub). Print on inkjet-printable discs or a label."}
              </div>
            </Section>
            <Section title="Tips">
              <ul className="list-disc space-y-1 pl-4 text-[11px] text-faint">
                <li>Click a layer to edit it; drag to move; handles resize and rotate. Moving layers snap to edges, centres and margins.</li>
                <li>Double-click text to edit it. Tokens like {"{title}"} and {"{year}"} update by themselves.</li>
                <li>Arrows nudge 0.5 mm (Shift: 5 mm). Ctrl+D duplicates, Delete removes.</li>
                <li>Drop an image file on the canvas to add it.</li>
              </ul>
            </Section>
          </>
        ) : null}
      </aside>

      <TemplatePicker open={modal === "templates"} onClose={() => setModal(null)} input={templateInput} ctx={ctx} current={art.template} onPick={pickTemplate} />
      <ExportDialog open={modal === "export"} onClose={() => setModal(null)} art={art} ctx={ctx} surface={surface} fileBase={disc.title || "Spindle"} />
      <Modal open={modal === "3d"} onClose={() => setModal(null)} title="3D preview" wide>
        <Suspense fallback={<div className="h-[70vh] text-sm text-muted">Loading 3D…</div>}>
          {modal === "3d" && <CasePreview art={art} ctx={ctx} />}
        </Suspense>
      </Modal>
    </div>
  );
}
