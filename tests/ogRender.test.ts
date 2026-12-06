// tests/ogRender.test.ts
import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { getSatoriFonts } from "@/og/fonts";
import { getLogoRaster } from "@/og/logo";

describe("og assets", () => {
  it("registers four static Mona Sans instances", () => {
    const fonts = getSatoriFonts();
    expect(fonts.map((f) => `${f.name}:${f.weight}`).sort()).toEqual([
      "Mona Sans Expanded:700",
      "Mona Sans:400",
      "Mona Sans:600",
      "Mona Sans:800",
    ]);
    for (const f of fonts) expect(f.data.length).toBeGreaterThan(50000);
  });

  it("logo raster has transparent corners and red body", async () => {
    const png = await getLogoRaster();
    const { data, info } = await sharp(png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => {
      const i = (y * info.width + x) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    };
    expect(px(1, 1)[3]).toBe(0); // corner alpha 0
    expect(px(64, 64)[3]).toBeGreaterThan(200); // center opaque
    expect(px(64, 64)[0]).toBeGreaterThan(120); // red-dominant
  });
});
