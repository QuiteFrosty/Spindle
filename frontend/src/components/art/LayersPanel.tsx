import type { Layer } from "../../lib/art/types";

const ICON: Record<Layer["type"], string> = { text: "T", image: "▣", tracklist: "≡", shape: "◆", texture: "░", spine: "▯" };

interface Props {
  layers: Layer[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onToggle: (id: string, key: "visible" | "locked") => void;
  onMove: (id: string, dir: 1 | -1) => void;
  onDuplicate: (id: string) => void;
  onDelete: (id: string) => void;
}

export default function LayersPanel({ layers, selectedId, onSelect, onToggle, onMove, onDuplicate, onDelete }: Props) {
  const top = [...layers].reverse();
  return (
    <div>
      <div className="max-h-[42vh] overflow-auto">
        {top.map((l) => (
          <div
            key={l.id}
            onClick={() => onSelect(l.id)}
            className={`group flex cursor-pointer items-center gap-2 border-l-2 px-2 py-1.5 text-xs ${l.id === selectedId ? "border-burn bg-panel2 text-text" : "border-transparent text-muted hover:bg-panel2/60"}`}
          >
            <span className="w-4 text-center font-mono text-faint">{ICON[l.type]}</span>
            <span className={`flex-1 truncate ${l.visible ? "" : "line-through opacity-50"}`}>{l.name}</span>
            <button title={l.visible ? "Hide" : "Show"} className={`${l.visible ? "opacity-0 group-hover:opacity-100" : "text-warn"}`} onClick={(e) => { e.stopPropagation(); onToggle(l.id, "visible"); }}>
              {l.visible ? "◉" : "○"}
            </button>
            <button title={l.locked ? "Unlock" : "Lock"} className={`${l.locked ? "text-warn" : "opacity-0 group-hover:opacity-100"}`} onClick={(e) => { e.stopPropagation(); onToggle(l.id, "locked"); }}>
              {l.locked ? "🔒" : "🔓"}
            </button>
          </div>
        ))}
        {!layers.length && <div className="px-3 py-2 text-xs text-faint">No layers yet. Add some with the toolbar.</div>}
      </div>
      {selectedId && (
        <div className="flex gap-1 border-t border-line px-2 py-1.5">
          <IconBtn title="Bring forward" onClick={() => onMove(selectedId, 1)}>↑</IconBtn>
          <IconBtn title="Send backward" onClick={() => onMove(selectedId, -1)}>↓</IconBtn>
          <IconBtn title="Duplicate (Ctrl+D)" onClick={() => onDuplicate(selectedId)}>⧉</IconBtn>
          <span className="flex-1" />
          <IconBtn title="Delete (Del)" onClick={() => onDelete(selectedId)} danger>✕</IconBtn>
        </div>
      )}
    </div>
  );
}

function IconBtn({ children, title, onClick, danger }: { children: string; title: string; onClick: () => void; danger?: boolean }) {
  return (
    <button title={title} onClick={onClick} className={`h-6 w-7 rounded border border-line text-xs ${danger ? "text-bad hover:border-bad" : "text-muted hover:border-burn hover:text-text"}`}>
      {children}
    </button>
  );
}
