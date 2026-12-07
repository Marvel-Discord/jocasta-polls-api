import { readFile } from "node:fs/promises";

// logo-128.png is the committed 128px raster of logo.svg (rounded corners
// baked in); regenerate it from the SVG only if the logo design changes.

let logoRaster: Promise<Buffer> | null = null;

export async function getLogoRaster(): Promise<Buffer> {
  logoRaster ??= readFile(
    new URL("../assets/og/logo-128.png", import.meta.url),
  ).catch((err) => {
    logoRaster = null;
    throw err;
  });
  return logoRaster;
}
