import { readFile } from "node:fs/promises";

import sharp from "sharp";

const LOGO_SIZE = 128;
const LOGO_RADIUS = Math.round(LOGO_SIZE / 6);

async function rasterizeLogo(): Promise<Buffer> {
  const svgBuf = await readFile(
    new URL("../assets/og/logo.svg", import.meta.url),
  );
  const rendered = await sharp(svgBuf, { unlimited: true })
    .resize(LOGO_SIZE, LOGO_SIZE)
    .png()
    .toBuffer();
  const mask = Buffer.from(
    `<svg width="${LOGO_SIZE}" height="${LOGO_SIZE}"><rect width="${LOGO_SIZE}" height="${LOGO_SIZE}" rx="${LOGO_RADIUS}" ry="${LOGO_RADIUS}" fill="#fff"/></svg>`,
  );
  return sharp(rendered)
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
}

let logoRaster: Promise<Buffer> | null = null;

export async function getLogoRaster(): Promise<Buffer> {
  logoRaster ??= rasterizeLogo().catch((err) => {
    logoRaster = null;
    throw err;
  });
  return logoRaster;
}
