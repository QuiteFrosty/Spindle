import { useRef, type RefObject } from "react";
import { duotoneFromPalette, FILTER_PRESETS } from "../../lib/art/filters";
import { getImage } from "../../lib/art/images";
import { TOKENS } from "../../lib/art/layout";
import { TEXTURES } from "../../lib/art/textures";
import type { BlendMode, CanvasDoc, Filters, ImageLayer, ImageSrc, Layer, ShapeKind, TextAlign } from "../../lib/art/types";
import { NO_FILTERS } from "../../lib/art/types";
import { imageDpi } from "../../lib/art/warnings";
import type { SourceFile } from "../../lib/types";
import { Segmented, Slider } from "../ui";
import { Check, ColorField, FontField, NumField, Section, Select } from "./controls";

interface Props {
  layer: Layer;
  doc: CanvasDoc;
  palette: string[];
  artSources: SourceFile[];
  onChange: (patch: Partial<Layer>, coalesce?: string) => void;
  onUpload: (file: File) => Promise<ImageSrc | null>;
  textRef: RefObject<HTMLTextAreaElement | null>;
}

const BLENDS: { value: BlendMode | "auto"; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "normal", label: "Normal" },
  { value: "multiply", label: "Multiply" },
  { value: "screen", label: "Screen" },
  { value: "overlay", label: "Overlay" },
];

export default function Properties({ layer: l, doc, palette, artSources, onChange, onUpload, textRef }: Props) {
  // typed helper: patch for the current layer type
  const set = <K extends keyof Layer>(k: K, v: Layer[K], coalesce?: string) => onChange({ [k]: v } as Partial<Layer>, coalesce);
  const setAny = (patch: Record<string, unknown>, coalesce?: string) => onChange(patch as Partial<Layer>, coalesce);

  return (
    <div className="text-sm">
      <Section title={TYPE_LABEL[l.type]}>
        <input className="field w-full text-xs" value={l.name} onChange={(e) => set("name", e.target.value, "name")} />
        {l.type !== "spine" && (
          <div className="grid grid-cols-4 gap-1.5">
            <NumField label="X" unit="mm" value={l.x} onChange={(v) => set("x", v)} />
            <NumField label="Y" unit="mm" value={l.y} onChange={(v) => set("y", v)} />
            <NumField label="W" unit="mm" value={l.w} min={1} onChange={(v) => set("w", v)} />
            {l.type === "text" ? <NumField label="Rot" unit="°" value={l.rotation} onChange={(v) => set("rotation", v)} /> : <NumField label="H" unit="mm" value={l.h} min={1} onChange={(v) => set("h", v)} />}
          </div>
        )}
        {l.type !== "text" && l.type !== "spine" && (
          <div className="grid grid-cols-4 gap-1.5">
            <NumField label="Rotate" unit="°" value={l.rotation} onChange={(v) => set("rotation", v)} />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Slider label="Opacity" value={l.opacity} min={0} max={1} onChange={(v) => set("opacity", v, "opacity")} format={(v) => `${Math.round(v * 100)}%`} />
          <Select label="Blend" value={l.blend ?? "auto"} options={BLENDS} onChange={(v) => set("blend", v === "auto" ? undefined : v)} />
        </div>
      </Section>

      {(l.type === "text" || l.type === "spine") && (
        <Section title="Text">
          <textarea
            ref={textRef}
            className="field min-h-[64px] w-full resize-y font-mono text-xs"
            value={l.text}
            onChange={(e) => setAny({ text: e.target.value }, "text")}
          />
          <div className="flex flex-wrap gap-1">
            {TOKENS.map((t) => (
              <button key={t} className="rounded border border-line px-1 font-mono text-[10px] text-muted hover:border-burn hover:text-text" title={`Insert ${t}`} onClick={() => setAny({ text: l.text + t })}>
                {t}
              </button>
            ))}
          </div>
          <FontField value={l.font} onChange={(f) => setAny({ font: f })} />
          <div className="grid grid-cols-3 gap-1.5">
            <NumField label="Size" unit="pt" value={l.sizePt} min={3} step={0.5} onChange={(v) => setAny({ sizePt: v }, "size")} />
            <NumField label="Tracking" unit="em" value={l.letterSpacing} step={0.01} onChange={(v) => setAny({ letterSpacing: v }, "ls")} />
            {l.type === "text" && <NumField label="Leading" unit="×" value={l.lineHeight} step={0.05} min={0.6} onChange={(v) => setAny({ lineHeight: v }, "lh")} />}
          </div>
          <ColorField label="Colour" value={l.color} palette={palette} onChange={(v) => setAny({ color: v }, "color")} />
          {l.type === "spine" && <ColorField label="Spine background" value={l.background} nullable palette={palette} onChange={(v) => setAny({ background: v }, "bg")} />}
          <Segmented<TextAlign> size="sm" value={l.align} onChange={(v) => setAny({ align: v })} options={[{ value: "left", label: "Left" }, { value: "center", label: "Centre" }, { value: "right", label: "Right" }]} />
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            <Check label="UPPERCASE" checked={l.uppercase} onChange={(v) => setAny({ uppercase: v })} />
            {l.type === "text" && <Check label="Wrap" checked={l.wrap} onChange={(v) => setAny({ wrap: v })} title="Wrap words onto new lines at the box edge" />}
            {l.type === "text" && <Check label="Shrink to fit" checked={l.fit} onChange={(v) => setAny({ fit: v })} title="Shrink lines that are wider than the box" />}
          </div>
          {l.type === "spine" && <div className="text-[11px] text-faint">Spine text runs along the fold. {l.side === "left" ? "Left spine reads bottom to top" : "Right spine reads top to bottom"}, like a shelf of CDs.</div>}
        </Section>
      )}

      {l.type === "tracklist" && (
        <>
          <Section title="Tracks">
            <Segmented size="sm" value={l.source} onChange={(v) => setAny({ source: v })} options={[{ value: "playlist", label: "From playlist" }, { value: "manual", label: "Write my own" }]} />
            {l.source === "manual" && (
              <textarea
                className="field min-h-[110px] w-full font-mono text-xs"
                placeholder={"One per line:\nSong title - Artist 3:45"}
                value={l.manual}
                onChange={(e) => setAny({ manual: e.target.value }, "manual")}
              />
            )}
            <Segmented size="sm" value={l.layout} onChange={(v) => setAny({ layout: v })} options={[{ value: "inline", label: "Title – Artist" }, { value: "stacked", label: "Artist below" }]} />
            <div className="grid grid-cols-2 gap-1.5">
              <Select label="Numbers" value={l.numbers} onChange={(v) => setAny({ numbers: v })} options={[{ value: "padded", label: "01, 02…" }, { value: "plain", label: "1, 2…" }, { value: "none", label: "None" }]} />
              <Select label="Columns" value={l.columns} onChange={(v) => setAny({ columns: v })} options={[{ value: 1, label: "One" }, { value: 2, label: "Two" }]} />
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              <Check label="Artist" checked={l.showArtist} onChange={(v) => setAny({ showArtist: v })} />
              <Check label="Lengths" checked={l.showLengths} onChange={(v) => setAny({ showLengths: v })} />
              <Check label="Total time" checked={l.showTotal} onChange={(v) => setAny({ showTotal: v })} />
              <Check label="Ruled lines" checked={l.lined} onChange={(v) => setAny({ lined: v })} />
              <Check label="Centred" checked={l.align === "center"} onChange={(v) => setAny({ align: v ? "center" : "left" })} />
            </div>
          </Section>
          <Section title="Type">
            <FontField value={l.font} onChange={(f) => setAny({ font: f })} />
            <div className="grid grid-cols-3 gap-1.5">
              <NumField label="Size" unit="pt" value={l.sizePt} min={3} step={0.5} onChange={(v) => setAny({ sizePt: v }, "size")} />
              <NumField label="Min" unit="pt" value={l.minSizePt} min={3} step={0.5} onChange={(v) => setAny({ minSizePt: v }, "min")} />
              <NumField label="Spacing" unit="×" value={l.rowSpacing} min={1} step={0.05} onChange={(v) => setAny({ rowSpacing: v }, "rs")} />
            </div>
            <Check label="Auto-fit: shrink to fit the box" checked={l.autoFit} onChange={(v) => setAny({ autoFit: v })} />
            <ColorField label="Titles" value={l.color} palette={palette} onChange={(v) => setAny({ color: v }, "color")} />
            <ColorField label="Artists, numbers, times" value={l.accent} palette={palette} onChange={(v) => setAny({ accent: v }, "accent")} />
            {l.lined && <ColorField label="Lines" value={l.lineColor} palette={palette} onChange={(v) => setAny({ lineColor: v }, "lc")} />}
          </Section>
        </>
      )}

      {l.type === "image" && <ImageProps l={l} palette={palette} artSources={artSources} setAny={setAny} onUpload={onUpload} />}

      {l.type === "shape" && (
        <Section title="Shape">
          <Select<ShapeKind>
            value={l.shape}
            onChange={(v) => setAny({ shape: v })}
            options={[
              { value: "rect", label: "Rectangle" },
              { value: "ellipse", label: "Ellipse" },
              { value: "line", label: "Line" },
              { value: "tape", label: "Masking tape" },
              { value: "label", label: "Sticker label" },
              { value: "ring", label: "Ring" },
            ]}
          />
          <ColorField label="Fill" value={l.fill} nullable palette={palette} onChange={(v) => setAny({ fill: v }, "fill")} />
          <ColorField label="Outline" value={l.stroke} nullable palette={palette} onChange={(v) => setAny({ stroke: v }, "stroke")} />
          <div className="grid grid-cols-3 gap-1.5">
            <NumField label="Outline" unit="mm" value={l.strokeWidth} min={0} step={0.1} onChange={(v) => setAny({ strokeWidth: v }, "sw")} />
            <NumField label={l.shape === "ring" ? "Thickness" : "Corners"} unit="mm" value={l.radius} min={0} step={0.5} onChange={(v) => setAny({ radius: v }, "r")} />
          </div>
          <Slider label="Shadow" value={l.shadow} min={0} max={1} onChange={(v) => setAny({ shadow: v }, "shadow")} format={(v) => `${Math.round(v * 100)}%`} />
        </Section>
      )}

      {l.type === "texture" && (
        <Section title="Texture">
          <div className="grid grid-cols-2 gap-1">
            {TEXTURES.map((t) => (
              <button key={t.id} onClick={() => setAny({ texture: t.id })} className={`rounded border px-2 py-1 text-xs ${l.texture === t.id ? "border-burn text-text" : "border-line text-muted hover:text-text"}`}>
                {t.label}
              </button>
            ))}
          </div>
          <Slider label="Intensity" value={l.intensity} min={0} max={1} onChange={(v) => setAny({ intensity: v }, "int")} format={(v) => `${Math.round(v * 100)}%`} />
          <ColorField label="Tint" value={l.color} palette={palette} onChange={(v) => setAny({ color: v }, "color")} />
          <button className="text-xs text-teal hover:underline" onClick={() => setAny({ seed: Math.floor(Math.random() * 1e6) })}>↻ Shuffle</button>
          <div className="text-[11px] text-faint">Textures aren't clickable on the canvas so they don't get in the way. Select them here in the layer list.</div>
        </Section>
      )}

      {doc.kind === "back" && l.type !== "spine" && l.type !== "texture" && l.type !== "image" && (
        <div className="px-3 py-2 text-[11px] text-faint">Keep text between the spine folds (orange lines).</div>
      )}
    </div>
  );
}

const TYPE_LABEL: Record<Layer["type"], string> = {
  text: "Text",
  image: "Image",
  tracklist: "Track list",
  shape: "Shape",
  texture: "Texture",
  spine: "Spine",
};

function ImageProps({ l, palette, artSources, setAny, onUpload }: { l: ImageLayer; palette: string[]; artSources: SourceFile[]; setAny: (p: Record<string, unknown>, c?: string) => void; onUpload: (f: File) => Promise<ImageSrc | null> }) {
  const file = useRef<HTMLInputElement>(null);
  const f = l.filters;
  const setF = (patch: Partial<Filters>, c?: string) => setAny({ filters: { ...f, ...patch } }, c);
  const dpi = imageDpi(l);
  const img = getImage(l.src);
  return (
    <>
      <Section title="Picture" right={dpi ? <span className={dpi < 200 ? "text-warn" : "text-good"}>{Math.round(dpi)} DPI</span> : undefined}>
        <div className="flex flex-wrap gap-1">
          {artSources.map((s) => {
            const on = l.src?.kind === "track-art" && l.src.sourceId === s.id;
            return (
              <button key={s.id} title={`${s.album ?? s.title} (${s.artist})`} onClick={() => setAny({ src: { kind: "track-art", sourceId: s.id } })} className={`h-10 w-10 overflow-hidden rounded border-2 ${on ? "border-burn" : "border-transparent"}`}>
                <img src={`/api/library/${s.id}/art`} alt="" className="h-full w-full object-cover" />
              </button>
            );
          })}
          <button className="h-10 rounded border border-dashed border-line px-2 text-xs text-muted hover:border-burn hover:text-text" onClick={() => file.current?.click()}>
            Upload…
          </button>
          <input
            ref={file}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={async (e) => {
              const fl = e.target.files?.[0];
              e.target.value = "";
              if (!fl) return;
              const src = await onUpload(fl);
              if (src) setAny({ src });
            }}
          />
        </div>
        {img && (
          <button className="text-xs text-teal hover:underline" onClick={() => setAny({ h: Math.round((l.w * img.height) / img.width * 10) / 10 })}>
            Match the picture's shape
          </button>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Slider label="Zoom" value={l.zoom} min={1} max={4} onChange={(v) => setAny({ zoom: v }, "zoom")} format={(v) => `${v.toFixed(2)}×`} />
          <Slider label="Corners" value={l.radius} min={0} max={Math.min(l.w, l.h) / 2} step={0.5} onChange={(v) => setAny({ radius: v }, "rad")} format={(v) => `${v.toFixed(1)} mm`} />
          <Slider label="Pan ←→" value={l.offsetX} min={-1} max={1} onChange={(v) => setAny({ offsetX: v }, "ox")} format={(v) => v.toFixed(2)} />
          <Slider label="Pan ↑↓" value={l.offsetY} min={-1} max={1} onChange={(v) => setAny({ offsetY: v }, "oy")} format={(v) => v.toFixed(2)} />
        </div>
        <Check label="Mirror" checked={l.flipX} onChange={(v) => setAny({ flipX: v })} />
      </Section>
      <Section title="Look">
        <div className="grid grid-cols-2 gap-1">
          {FILTER_PRESETS.map((p) => (
            <button
              key={p.id}
              className="rounded border border-line px-2 py-1 text-xs text-muted hover:border-burn hover:text-text"
              onClick={() => setAny({ filters: { ...NO_FILTERS, ...p.filters, ...(p.id === "duo" ? { duotone: duotoneFromPalette(palette) } : {}) } })}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Slider label="Brightness" value={f.brightness} min={-1} max={1} onChange={(v) => setF({ brightness: v }, "f.b")} format={(v) => v.toFixed(2)} />
          <Slider label="Contrast" value={f.contrast} min={-1} max={1} onChange={(v) => setF({ contrast: v }, "f.c")} format={(v) => v.toFixed(2)} />
          <Slider label="Saturation" value={f.saturation} min={-1} max={1} onChange={(v) => setF({ saturation: v }, "f.s")} format={(v) => v.toFixed(2)} />
          <Slider label="Fade" value={f.fade} min={0} max={1} onChange={(v) => setF({ fade: v }, "f.f")} format={(v) => v.toFixed(2)} />
          <Slider label="Sun-bleached" value={f.sunBleached} min={0} max={1} onChange={(v) => setF({ sunBleached: v }, "f.sb")} format={(v) => v.toFixed(2)} />
          <Slider label="Vignette" value={f.vignette} min={0} max={1} onChange={(v) => setF({ vignette: v }, "f.v")} format={(v) => v.toFixed(2)} />
          <Slider label="Grain" value={f.grain} min={0} max={1} onChange={(v) => setF({ grain: v }, "f.g")} format={(v) => v.toFixed(2)} />
        </div>
        <Check label="Duotone" checked={!!f.duotone} onChange={(v) => setF({ duotone: v ? duotoneFromPalette(palette) : null })} />
        {f.duotone && (
          <div className="grid grid-cols-2 gap-2">
            <ColorField label="Shadows" value={f.duotone.dark} palette={palette} onChange={(v) => setF({ duotone: { ...f.duotone!, dark: v ?? "#000000" } }, "f.dd")} />
            <ColorField label="Highlights" value={f.duotone.light} palette={palette} onChange={(v) => setF({ duotone: { ...f.duotone!, light: v ?? "#ffffff" } }, "f.dl")} />
          </div>
        )}
        <Check label="Halftone" checked={!!f.halftone} onChange={(v) => setF({ halftone: v ? { cellMm: 1.4, angle: 45, ink: palette[palette.length - 1] ?? "#111111", paper: "#f4efe4" } : null })} />
        {f.halftone && (
          <>
            <div className="grid grid-cols-2 gap-2">
              <Slider label="Dot size" value={f.halftone.cellMm} min={0.5} max={4} step={0.1} onChange={(v) => setF({ halftone: { ...f.halftone!, cellMm: v } }, "f.hc")} format={(v) => `${v.toFixed(1)} mm`} />
              <Slider label="Angle" value={f.halftone.angle} min={0} max={90} step={1} onChange={(v) => setF({ halftone: { ...f.halftone!, angle: v } }, "f.ha")} format={(v) => `${v}°`} />
            </div>
            <ColorField label="Ink" value={f.halftone.ink} palette={palette} onChange={(v) => setF({ halftone: { ...f.halftone!, ink: v ?? "#111111" } }, "f.hi")} />
            <ColorField label="Paper" value={f.halftone.paper} palette={palette} onChange={(v) => setF({ halftone: { ...f.halftone!, paper: v ?? "#ffffff" } }, "f.hp")} />
          </>
        )}
      </Section>
    </>
  );
}
