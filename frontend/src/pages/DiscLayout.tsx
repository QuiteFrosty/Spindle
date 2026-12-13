import { useEffect } from "react";
import { NavLink, Outlet, useParams } from "react-router";
import { DiscIcon } from "../components/ui";
import { computeCapacity } from "../lib/capacity";
import { fmtMs } from "../lib/format";
import { useDisc } from "../store/disc";
import { useLibrary } from "../store/library";
import { toast } from "../store/toast";

export default function DiscLayout() {
  const { id } = useParams();
  const { disc, load, error, update, saving, flush } = useDisc();
  const { load: loadLib, loaded, byId } = useLibrary();

  useEffect(() => {
    if (id) load(id);
    if (!loaded) loadLib().catch(toast.error);
  }, [id, load, loaded, loadLib]);

  useEffect(() => {
    const before = () => void flush();
    window.addEventListener("beforeunload", before);
    return () => {
      window.removeEventListener("beforeunload", before);
      void flush();
    };
  }, [flush]);

  if (error) return <div className="p-8 text-bad">{error}</div>;
  if (!disc || disc.id !== id) return <div className="flex h-full items-center justify-center text-muted"><DiscIcon className="h-10 w-10" spinning /></div>;
  const cap = computeCapacity(disc, byId);
  const tab = ({ isActive }: { isActive: boolean }) =>
    `relative px-4 py-2.5 text-sm transition-colors ${isActive ? "text-text after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-burn" : "text-muted hover:text-text"}`;

  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-panel/60 px-5 pt-3">
        <div className="min-w-0 pb-2">
          <input
            className="w-[min(28rem,60vw)] bg-transparent font-display text-xl outline-none placeholder:text-faint focus:text-burn2"
            value={disc.title}
            onChange={(e) => update({ title: e.target.value })}
            placeholder="Name this disc"
            aria-label="Disc title"
          />
          <div className="flex gap-3 text-xs">
            <input className="w-56 bg-transparent text-muted outline-none placeholder:text-faint" value={disc.subtitle ?? ""} placeholder="Subtitle (e.g. Vol. 2)" onChange={(e) => update({ subtitle: e.target.value })} />
            <input className="w-48 bg-transparent text-muted outline-none placeholder:text-faint" value={disc.performer} placeholder="Performer (CD-Text)" title="Disc performer, written as CD-Text" onChange={(e) => update({ performer: e.target.value })} />
          </div>
        </div>
        <nav className="flex self-end">
          <NavLink end to={`/disc/${disc.id}`} className={tab}>1 · Build</NavLink>
          <NavLink to={`/disc/${disc.id}/art`} className={tab}>2 · Design</NavLink>
          <NavLink to={`/disc/${disc.id}/burn`} className={tab}>3 · Burn</NavLink>
        </nav>
        <div className="ml-auto pb-2 text-right text-xs text-muted">
          <div className={cap.fits ? "" : "text-bad"}>
            {disc.tracks.length} tracks · {fmtMs(cap.usedMs)}
          </div>
          <div className="text-faint">{saving ? "Saving…" : "Saved"}</div>
        </div>
      </div>
      <div className="min-h-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}
