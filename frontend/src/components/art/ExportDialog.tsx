import { useState } from "react";
import { renderDocToCanvas } from "../../lib/art/layout";
import { preloadImages } from "../../lib/art/images";
import { PRINT_PX_PER_MM, SHEETS } from "../../lib/art/specs";
import type { ArtContext, ArtProject, SurfaceKind } from "../../lib/art/types";
import { toast } from "../../store/toast";
import { Button, Modal, Segmented } from "../ui";
import { Check } from "./controls";

interface Props {
  open: boolean;
  onClose: () => void;
  art: ArtProject;
  ctx: ArtContext;
  surface: SurfaceKind;
  fileBase: string;
}

const NAMES: Record<SurfaceKind, string> = { front: "Front cover", back: "Back tray card (with spines)", booklet: "Booklet (outside + inside)", disc: "Disc face" };

function download(data: Blob, name: string) {
  const url = URL.createObjectURL(data);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export default function ExportDialog({ open, onClose, art, ctx, surface, fileBase }: Props) {
  const [want, setWant] = useState<Record<SurfaceKind, boolean>>({ front: true, back: true, disc: false, booklet: true });
  const [layout, setLayout] = useState<"pieces" | "letter" | "a4">("letter");
  const [marks, setMarks] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const kinds: SurfaceKind[] = ["front", "back", "disc", ...(art.booklet ? (["booklet"] as SurfaceKind[]) : [])];
  const chosen = kinds.filter((k) => want[k]);

  const pdf = async (testOnly: boolean) => {
    setBusy(testOnly ? "test" : "pdf");
    try {
      const { exportPdf } = await import("../../lib/art/pdf");
      const bytes = await exportPdf(art, ctx, { surfaces: testOnly ? [] : chosen, layout, marks, testPage: testOnly });
      download(new Blob([bytes as BlobPart], { type: "application/pdf" }), testOnly ? "spindle-print-test.pdf" : `${fileBase} - print.pdf`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  const png = async () => {
    setBusy("png");
    try {
      const doc = surface === "booklet" && art.booklet ? art.booklet : art[surface === "booklet" ? "front" : surface];
      const srcs = doc.layers.flatMap((l) => (l.type === "image" && l.src ? [l.src] : []));
      await preloadImages(srcs);
      const c = renderDocToCanvas(doc, ctx, PRINT_PX_PER_MM, { bleed: true });
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
      if (blob) download(blob, `${fileBase} - ${surface}.png`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Print & export">
      <div className="space-y-4 text-sm">
        <div>
          <div className="mb-1.5 text-xs text-muted">Include</div>
          <div className="grid gap-1.5">
            {kinds.map((k) => (
              <Check key={k} label={NAMES[k]} checked={want[k]} onChange={(v) => setWant({ ...want, [k]: v })} />
            ))}
          </div>
          {want.booklet && art.booklet && want.front && <div className="mt-1 text-[11px] text-faint">The booklet's outside already contains the front cover, so it isn't printed twice.</div>}
        </div>
        <div>
          <div className="mb-1.5 text-xs text-muted">Paper</div>
          <Segmented
            value={layout}
            onChange={setLayout}
            options={[
              { value: "letter", label: SHEETS.letter.label, title: "Pieces arranged on 8.5×11 in sheets" },
              { value: "a4", label: SHEETS.a4.label, title: "Pieces arranged on A4 sheets" },
              { value: "pieces", label: "One per page", title: "Each piece on its own page at exact size, for print shops" },
            ]}
          />
        </div>
        <Check label="Crop marks and fold marks" checked={marks} onChange={setMarks} />
        <div className="rounded-md border border-warn/40 bg-warn/10 p-3 text-xs text-text">
          Print at <b>100% / "Actual size"</b>, never "Fit to page", or the cover won't fit the case. Print the test page first and check the ruler measures 150 mm. 300 DPI, 3 mm bleed, text as crisp vector outlines.
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={() => pdf(false)} disabled={!!busy || !chosen.length}>{busy === "pdf" ? "Building PDF…" : "Download PDF"}</Button>
          <Button onClick={() => pdf(true)} disabled={!!busy}>{busy === "test" ? "…" : "Print test page"}</Button>
          <Button variant="ghost" onClick={png} disabled={!!busy} title="This surface, 300 DPI with bleed">{busy === "png" ? "…" : `PNG of ${surface}`}</Button>
        </div>
      </div>
    </Modal>
  );
}
