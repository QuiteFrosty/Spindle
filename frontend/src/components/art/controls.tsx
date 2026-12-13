import { useEffect, useState, type ReactNode } from "react";
import { FONTS, weightsFor } from "../../lib/art/fonts";
import type { FontRef } from "../../lib/art/types";

/** Number input that lets you type freely and commits parsed values. */
export function NumField({ label, value, onChange, step = 0.5, min, max, unit, w = "w-full" }: { label?: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; w?: string }) {
  const [text, setText] = useState(fmt(value));
  const [focus, setFocus] = useState(false);
  useEffect(() => {
    if (!focus) setText(fmt(value));
  }, [value, focus]);
  const commit = (s: string) => {
    const v = parseFloat(s);
    if (!Number.isFinite(v)) return;
    onChange(clamp(v, min, max));
  };
  return (
    <label className={`block text-xs text-muted ${w}`}>
      {label && <div className="mb-0.5">{label}</div>}
      <div className="flex items-center rounded border border-line bg-ink focus-within:border-burn">
        <input
          className="w-full min-w-0 bg-transparent px-1.5 py-1 font-mono text-xs text-text outline-none"
          value={text}
          inputMode="decimal"
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setFocus(false);
            commit(text);
          }}
          onChange={(e) => {
            setText(e.target.value);
            commit(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const d = (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
              const v = clamp(Math.round((value + d) * 1000) / 1000, min, max);
              setText(fmt(v));
              onChange(v);
            }
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
        />
        {unit && <span className="pr-1.5 text-[10px] text-faint">{unit}</span>}
      </div>
    </label>
  );
}

function fmt(v: number) {
  return String(Math.round(v * 100) / 100);
}
function clamp(v: number, min?: number, max?: number) {
  if (min !== undefined) v = Math.max(min, v);
  if (max !== undefined) v = Math.min(max, v);
  return v;
}

export function ColorField({ label, value, onChange, palette, nullable }: { label: string; value: string | null; onChange: (v: string | null) => void; palette: string[]; nullable?: boolean }) {
  return (
    <div className="text-xs text-muted">
      <div className="mb-1">{label}</div>
      <div className="flex flex-wrap items-center gap-1">
        <label className="relative h-6 w-8 cursor-pointer overflow-hidden rounded border border-line" title={value ?? "none"} style={{ background: value ?? "transparent" }}>
          {!value && <span className="absolute inset-0 flex items-center justify-center text-bad">⦸</span>}
          <input type="color" className="absolute inset-0 cursor-pointer opacity-0" value={value ?? "#ffffff"} onChange={(e) => onChange(e.target.value)} />
        </label>
        {palette.map((c, i) => (
          <button key={c + i} title={c} onClick={() => onChange(c)} className={`h-5 w-5 rounded-sm border ${c === value ? "border-text" : "border-line"}`} style={{ background: c }} />
        ))}
        {nullable && (
          <button onClick={() => onChange(null)} className={`h-5 rounded-sm border px-1 text-[10px] ${value === null ? "border-text text-text" : "border-line"}`}>none</button>
        )}
      </div>
    </div>
  );
}

export function FontField({ value, onChange }: { value: FontRef; onChange: (f: FontRef) => void }) {
  const faces = weightsFor(value.family);
  const faceKey = `${value.weight}${value.italic ? "i" : ""}`;
  return (
    <div className="grid grid-cols-[1fr_auto] gap-1">
      <select
        className="field text-xs"
        value={value.family}
        style={{ fontFamily: `"SP ${value.family}"` }}
        onChange={(e) => {
          const fam = e.target.value;
          const opts = weightsFor(fam);
          const best = opts.reduce((a, o) => (Math.abs(o.weight - value.weight) + (o.italic !== !!value.italic ? 50 : 0) < Math.abs(a.weight - value.weight) + (a.italic !== !!value.italic ? 50 : 0) ? o : a), opts[0]);
          onChange({ family: fam, weight: best.weight, italic: best.italic || undefined });
        }}
      >
        {FONTS.map((f) => (
          <option key={f.family} value={f.family}>{f.label}</option>
        ))}
      </select>
      <select
        className="field text-xs"
        value={faceKey}
        onChange={(e) => {
          const f = faces.find((o) => `${o.weight}${o.italic ? "i" : ""}` === e.target.value)!;
          onChange({ family: value.family, weight: f.weight, italic: f.italic || undefined });
        }}
      >
        {faces.map((o) => (
          <option key={`${o.weight}${o.italic}`} value={`${o.weight}${o.italic ? "i" : ""}`}>
            {WEIGHT_NAMES[o.weight] ?? o.weight}
            {o.italic ? " italic" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

const WEIGHT_NAMES: Record<number, string> = { 400: "Regular", 500: "Medium", 700: "Bold" };

export function Section({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="border-b border-line px-3 py-3">
      <div className="mb-2 flex items-center justify-between text-[11px] font-semibold tracking-wider text-faint uppercase">
        <span>{title}</span>
        {right}
      </div>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

export function Check({ label, checked, onChange, title }: { label: string; checked: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted select-none" title={title}>
      <input type="checkbox" className="accent-[var(--color-burn)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Select<T extends string | number>({ label, value, options, onChange }: { label?: string; value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <label className="block text-xs text-muted">
      {label && <div className="mb-0.5">{label}</div>}
      <select
        className="field w-full text-xs"
        value={String(value)}
        onChange={(e) => onChange(options.find((o) => String(o.value) === e.target.value)!.value)}
      >
        {options.map((o) => (
          <option key={String(o.value)} value={String(o.value)}>{o.label}</option>
        ))}
      </select>
    </label>
  );
}
