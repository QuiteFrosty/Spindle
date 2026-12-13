import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router";
import { api } from "../lib/api";
import type { Health } from "../lib/types";
import { useToasts } from "../store/toast";
import { toast } from "../store/toast";
import { Button, DiscIcon } from "./ui";

export default function Shell() {
  const [health, setHealth] = useState<Health | null>(null);
  const [offline, setOffline] = useState(false);
  const navigate = useNavigate();

  useEffect(() => {
    let alive = true;
    const check = () =>
      api.health().then(
        (h) => alive && (setHealth(h), setOffline(false)),
        () => alive && setOffline(true),
      );
    check();
    const t = setInterval(check, 15000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  const newDisc = async () => {
    try {
      const d = await api.createDisc({ title: "Untitled Disc" });
      navigate(`/disc/${d.id}`);
    } catch (e) {
      toast.error(e);
    }
  };

  const link = ({ isActive }: { isActive: boolean }) => `rounded-md px-3 py-1.5 text-sm ${isActive ? "bg-panel2 text-text" : "text-muted hover:text-text"}`;

  return (
    <div className="flex h-full flex-col">
      <header className="flex shrink-0 items-center gap-4 border-b border-line bg-panel px-4 py-2">
        <NavLink to="/" className="flex items-center gap-2">
          <DiscIcon className="h-7 w-7 text-burn" />
          <span className="font-display text-lg tracking-wide">SPINDLE</span>
        </NavLink>
        <span className="hidden text-xs text-faint md:inline">Burn it. Design it. Shelve it.</span>
        <nav className="ml-4 flex gap-1">
          <NavLink to="/" end className={link}>Shelf</NavLink>
          <NavLink to="/library" className={link}>Library</NavLink>
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {health && (
            <span className="hidden text-xs text-faint lg:inline" title={JSON.stringify(health.tools, null, 1)}>
              Burner: <span className="text-muted">{health.burner}</span>
              {!health.tools.ffmpeg && <span className="ml-2 text-bad">FFmpeg missing</span>}
            </span>
          )}
          <Button variant="primary" onClick={newDisc}>+ New Disc</Button>
        </div>
      </header>
      {offline && (
        <div className="border-b border-bad/40 bg-bad/10 px-4 py-2 text-sm text-bad">
          The Spindle backend isn't running. Start it with <code className="font-mono">spindle</code> (or{" "}
          <code className="font-mono">uvicorn spindle.main:app --port 8000</code> in backend/), then this page reconnects.
        </div>
      )}
      <main className="min-h-0 flex-1 overflow-auto">
        <Outlet />
      </main>
      <Toasts />
    </div>
  );
}

function Toasts() {
  const { toasts, dismiss } = useToasts();
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-[60] flex w-96 max-w-[calc(100vw-2rem)] flex-col gap-2">
      {toasts.map((t) => (
        <div
          key={t.id}
          onClick={() => dismiss(t.id)}
          className={`pointer-events-auto cursor-pointer rounded-lg border px-3 py-2 text-sm shadow-xl ${
            t.kind === "error" ? "border-bad/40 bg-[#2a1716] text-[#ffb4ae]" : t.kind === "success" ? "border-good/40 bg-[#1a2414] text-[#cfe9b4]" : "border-line bg-panel2"
          }`}
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}
