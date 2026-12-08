import { readFile } from "node:fs/promises";

import sharp from "sharp";

// logo-icon.svg is the icon-only vector mark (pure paths, fill="white"). It is
// recoloured to the hex of the card text it sits next to and rasterized to a
// PNG data URL, memoized per colour. 160px is > 2x the largest displayed mark
// box (40*f = 67px at the 2000px render width) so it stays crisp.
const RASTER_SIZE = 160;

const srcByColour = new Map<string, string>();

export async function getLogoSrc(colour: string): Promise<string> {
  const cached = srcByColour.get(colour);
  if (cached) return cached;
  const svg = await readFile(
    new URL("../assets/opengraph/logo-icon.svg", import.meta.url),
    "utf8",
  );
  const recoloured = svg.replaceAll('fill="white"', `fill="${colour}"`);
  const png = await sharp(Buffer.from(recoloured))
    .resize(RASTER_SIZE, RASTER_SIZE)
    .png()
    .toBuffer();
  const src = `data:image/png;base64,${png.toString("base64")}`;
  srcByColour.set(colour, src);
  return src;
}
