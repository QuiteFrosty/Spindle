import type { ButtonHTMLAttributes, ReactNode } from "react";
import { useEffect } from "react";

type Variant = "primary" | "ghost" | "subtle" | "danger";

export function Button({ variant = "subtle", size = "md", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md" }) {
  const v = {
    primary: "bg-burn text-ink hover:bg-burn2 font-semibold",
    ghost: "hover:bg-panel2 text-text",
    subtle: "bg-panel2 hover:bg-line text-text border border-line",
    danger: "bg-bad/15 text-bad hover:bg-bad/25 border border-bad/30",
  }[variant];
  const s = size === "sm" ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm";
  return <button {...p} className={`inline-flex items-center gap-1.5 rounded-md transition-colors disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap ${v} ${s} ${className}`} />;
}

export function Badge({ children, tone = "muted", title }: { children: ReactNode; tone?: "muted" | "good" | "warn" | "bad" | "burn" | "teal"; title?: string }) {
  const t = {
    muted: "bg-panel2 text-muted border-line",
    good: "bg-good/10 text-good border-good/30",
    warn: "bg-warn/10 text-warn border-warn/30",
    bad: "bg-bad/10 text-bad border-bad/30",
    burn: "bg-burn/10 text-burn border-burn/30",
    teal: "bg-teal/10 text-teal border-teal/30",
  }[tone];
  return <span title={title} className={`inline-flex items-center rounded border px-1.5 py-px font-mono text-[10px] leading-4 whitespace-nowrap ${t}`}>{children}</span>;
}

export function Segmented<T extends string | number>({ value, options, onChange, size = "md" }: { value: T; options: { value: T; label: ReactNode; title?: string }[]; onChange: (v: T) => void; size?: "sm" | "md" }) {
  return (
    <div className="inline-flex rounded-md border border-line bg-ink p-0.5">
      {options.map((o) => (
        <button
          key={String(o.value)}
          title={o.title}
          onClick={() => onChange(o.value)}
          className={`rounded ${size === "sm" ? "px-2 py-0.5 text-xs" : "px-2.5 py-1 text-sm"} transition-colors ${o.value === value ? "bg-panel2 text-text shadow" : "text-muted hover:text-text"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange, label, title }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; title?: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm select-none" title={title}>
      <span className={`relative h-4 w-7 rounded-full transition-colors ${checked ? "bg-burn" : "bg-line"}`}>
        <span className={`absolute top-0.5 h-3 w-3 rounded-full bg-text transition-all ${checked ? "left-3.5" : "left-0.5"}`} />
      </span>
      <input type="checkbox" className="sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

export function Slider({ label, value, min, max, step = 0.01, onChange, format, onCommit }: { label: string; value: number; min: number; max: number; step?: number; onChange: (v: number) => void; format?: (v: number) => string; onCommit?: () => void }) {
  return (
    <label className="block text-xs text-muted">
      <div className="mb-0.5 flex justify-between">
        <span>{label}</span>
        <span className="font-mono text-text">{format ? format(value) : value}</span>
      </div>
      <input type="range" className="w-full" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} onPointerUp={onCommit} />
    </label>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block text-xs text-muted">
      <div className="mb-1">{label}</div>
      {children}
      {hint && <div className="mt-1 text-[11px] text-faint">{hint}</div>}
    </label>
  );
}

export function ProgressBar({ value, tone = "burn", striped }: { value: number | null; tone?: "burn" | "teal" | "good" | "bad"; striped?: boolean }) {
  const bg = { burn: "bg-burn", teal: "bg-teal", good: "bg-good", bad: "bg-bad" }[tone];
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-line">
      <div className={`h-full rounded-full transition-[width] duration-300 ${bg} ${striped || value === null ? "stripes" : ""}`} style={{ width: `${value === null ? 100 : Math.max(2, Math.min(100, value * 100))}%` }} />
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onMouseDown={onClose}>
      <div className={`max-h-[90vh] w-full overflow-auto rounded-xl border border-line bg-panel shadow-2xl ${wide ? "max-w-5xl" : "max-w-lg"}`} onMouseDown={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-4 py-3">
          <div className="font-semibold">{title}</div>
          <button className="text-muted hover:text-text" onClick={onClose} aria-label="Close">✕</button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-line p-10 text-center text-muted">
      <DiscIcon className="h-10 w-10 opacity-40" />
      <div className="text-text">{title}</div>
      {children}
    </div>
  );
}

export function DiscIcon({ className = "h-5 w-5", spinning }: { className?: string; spinning?: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} ${spinning ? "spin-slow" : ""}`} fill="none">
      <circle cx="12" cy="12" r="10.5" fill="currentColor" opacity=".18" />
      <circle cx="12" cy="12" r="10.5" stroke="currentColor" strokeWidth="1.2" />
      <path d="M12 3.5a8.5 8.5 0 0 1 8.2 6.3" stroke="currentColor" strokeWidth="1" opacity=".6" />
      <circle cx="12" cy="12" r="3.4" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="12" cy="12" r="1.1" fill="currentColor" />
    </svg>
  );
}

export function ArtThumb({ url, size = 36, className = "" }: { url: string | null; size?: number; className?: string }) {
  return url ? (
    <img src={url} alt="" loading="lazy" className={`shrink-0 rounded object-cover ${className}`} style={{ width: size, height: size }} />
  ) : (
    <div className={`flex shrink-0 items-center justify-center rounded bg-panel2 text-faint ${className}`} style={{ width: size, height: size }}>
      <DiscIcon className="h-1/2 w-1/2" />
    </div>
  );
}
