import { useEffect, useState } from "react";
import { preloadImages } from "../../lib/art/images";
import { renderDocToCanvas } from "../../lib/art/layout";
import { buildTemplate, TEMPLATES, type TemplateInput } from "../../lib/art/templates";
import type { ArtContext, ArtProject, TemplateId } from "../../lib/art/types";
import { Modal } from "../ui";

interface Props {
  open: boolean;
  onClose: () => void;
  input: TemplateInput;
  ctx: ArtContext;
  current: TemplateId | null;
  onPick: (art: ArtProject) => void;
}

export default function TemplatePicker({ open, onClose, input, ctx, current, onPick }: Props) {
  const [previews, setPreviews] = useState<Record<string, { front: string; back: string }>>({});

  useEffect(() => {
    if (!open) return;
    let alive = true;
    (async () => {
      await preloadImages(input.artSources.slice(0, 9).map((id) => ({ kind: "track-art" as const, sourceId: id })));
      if (input.hero) await preloadImages([input.hero]);
      const out: Record<string, { front: string; back: string }> = {};
      for (const t of TEMPLATES) {
        const art = buildTemplate(t.id, input);
        out[t.id] = {
          front: renderDocToCanvas(art.front, ctx, 2).toDataURL("image/jpeg", 0.85),
          back: renderDocToCanvas(art.back, ctx, 1.4).toDataURL("image/jpeg", 0.85),
        };
        if (!alive) return;
        setPreviews({ ...out });
        await new Promise((r) => setTimeout(r, 0));
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, input, ctx]);

  return (
    <Modal open={open} onClose={onClose} title="Start from a template" wide>
      <p className="mb-4 text-sm text-muted">
        Templates fill the front, back, spines and disc from your playlist: title, track list and album art. You can change everything afterwards, and Ctrl+Z brings back what you had.
      </p>
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            className={`group rounded-lg border p-2 text-left transition-colors ${current === t.id ? "border-burn" : "border-line hover:border-muted"}`}
            onClick={() => {
              onPick(buildTemplate(t.id, input));
              onClose();
            }}
          >
            <div className="relative mb-2 aspect-square overflow-hidden rounded bg-ink">
              {previews[t.id] ? <img src={previews[t.id].front} alt="" className="h-full w-full" /> : <div className="stripes h-full w-full opacity-30" />}
            </div>
            {previews[t.id] && <img src={previews[t.id].back} alt="" className="mb-2 w-full rounded opacity-80" />}
            <div className="text-sm font-semibold">{t.label}</div>
            <div className="text-xs text-faint">{t.blurb}</div>
          </button>
        ))}
      </div>
    </Modal>
  );
}
