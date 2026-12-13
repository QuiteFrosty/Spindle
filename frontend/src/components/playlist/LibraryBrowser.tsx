import { useMemo, useState } from "react";
import { Link } from "react-router";
import { fmtMs, qualityBadge } from "../../lib/format";
import type { SourceFile } from "../../lib/types";
import { ArtThumb, Badge, Button } from "../ui";

export default function LibraryBrowser({ sources, onDisc, onAdd }: { sources: SourceFile[]; onDisc: Set<string>; onAdd: (ids: string[]) => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return sources.filter((s) => !s.missing && terms.every((t) => `${s.title} ${s.artist} ${s.album ?? ""}`.toLowerCase().includes(t)));
  }, [sources, q]);
  const toggle = (id: string) => {
    const n = new Set(sel);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    setSel(n);
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line p-3">
        <input className="field w-full" placeholder={`Search ${sources.length} files…`} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="flex items-center gap-2 px-3 py-2 text-xs text-muted">
        <span>{sel.size ? `${sel.size} selected` : "Click + or select several"}</span>
        <div className="ml-auto flex gap-1">
          {sel.size > 0 && <Button size="sm" variant="primary" onClick={() => { onAdd([...sel]); setSel(new Set()); }}>Add {sel.size}</Button>}
          {list.length > 0 && !sel.size && <Button size="sm" variant="ghost" onClick={() => setSel(new Set(list.map((s) => s.id)))}>Select all</Button>}
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto px-1 pb-3">
        {list.map((s) => (
          <li key={s.id} className={`group flex items-center gap-2 rounded-md px-2 py-1 ${sel.has(s.id) ? "bg-burn/10" : "hover:bg-panel2"}`}>
            <input type="checkbox" checked={sel.has(s.id)} onChange={() => toggle(s.id)} aria-label={`Select ${s.title}`} />
            <ArtThumb url={s.artUrl} size={30} />
            <div className="min-w-0 flex-1 cursor-pointer" onClick={() => toggle(s.id)}>
              <div className="truncate text-[13px]">{s.title}</div>
              <div className="flex items-center gap-1 truncate text-[11px] text-muted">
                <span className="truncate">{s.artist}</span>
              </div>
            </div>
            <div className="flex flex-col items-end gap-0.5">
              <span className="font-mono text-[10px] text-muted">{fmtMs(s.durationMs)}</span>
              <Badge tone={s.lossless ? "good" : "muted"}>{qualityBadge(s)}</Badge>
            </div>
            <button onClick={() => onAdd([s.id])} className={`rounded px-1.5 text-lg leading-none ${onDisc.has(s.id) ? "text-faint" : "text-burn"} hover:bg-line`} title={onDisc.has(s.id) ? "Already on the disc; add again" : "Add to disc"}>+</button>
          </li>
        ))}
        {!sources.length && (
          <li className="p-4 text-center text-sm text-muted">
            The library is empty. Drop music files on this page, or go to the <Link to="/library" className="text-burn underline">Library</Link> to scan a folder.
          </li>
        )}
      </ul>
    </div>
  );
}
