import { describe, expect, it } from "vitest";
import { normalizeArt } from "../factory";

describe("normalizeArt", () => {
  it("returns null when there is no artwork", () => {
    expect(normalizeArt(null)).toBeNull();
    expect(normalizeArt("nope")).toBeNull();
  });

  it("fills in missing surfaces and layer fields from partial artwork", () => {
    const art = normalizeArt({
      template: "collage",
      front: { layers: [{ type: "image", src: { kind: "asset", assetId: "a.png" } }, { type: "text", text: "{title}" }] },
    })!;
    expect(art.back.layers).toEqual([]);
    expect(art.disc.discOuterMm).toBeGreaterThan(0);
    expect(art.booklet).toBeNull();
    expect(art.palette.length).toBeGreaterThan(0);
    const [img, text] = art.front.layers;
    expect(img.type === "image" && img.filters).toBeTruthy();
    expect(text.type === "text" && text.font.family).toBe("Inter");
    expect(img.id).not.toBe(text.id);
    expect(art.front.widthMm).toBe(120);
  });

  it("drops layers it doesn't understand and keeps the user's values", () => {
    const art = normalizeArt({ front: { background: "#123456", layers: [{ type: "hologram" }, { type: "shape", fill: "#ff0000", x: 7 }] } })!;
    expect(art.front.background).toBe("#123456");
    expect(art.front.layers).toHaveLength(1);
    expect(art.front.layers[0]).toMatchObject({ type: "shape", fill: "#ff0000", x: 7 });
  });
});
