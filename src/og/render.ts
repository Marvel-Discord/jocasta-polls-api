import { performance } from "node:perf_hooks";

import { Resvg, type RenderedImage as ResvgImage } from "@resvg/resvg-js";
import satori, { type Font } from "satori";
import sharp from "sharp";

import { getSatoriFonts } from "@/og/fonts";

export type SatoriElement = { type: string; props: Record<string, unknown> };

export interface RenderedImage {
  image: Buffer;
  width: number;
  height: number;
  renderMs: number;
}

export const BASE_WIDTH = 1200;
const PROBE_HEIGHT = 1500;
const CROP_PAD = 36;
const MIN_HEIGHT_DEFAULT = 630;
const ALPHA_SCAN_THRESHOLD = 10;

/** Single quality knob for the served WebP artifacts (text-heavy cards stay crisp at 90). */
export const OG_WEBP_QUALITY = 90;

/* resvg emits premultiplied RGBA (RGB already scaled by A/255); WebP stores straight alpha. */
function unpremultiplyInPlace(rgba: Buffer): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a > 0 && a < 255) {
      rgba[i] = Math.round((rgba[i] * 255) / a);
      rgba[i + 1] = Math.round((rgba[i + 1] * 255) / a);
      rgba[i + 2] = Math.round((rgba[i + 2] * 255) / a);
    }
  }
}

async function encodeWebp(
  rgba: Buffer,
  width: number,
  height: number,
): Promise<Buffer> {
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .webp({ quality: OG_WEBP_QUALITY })
    .toBuffer();
}

async function trimPixels(
  rendered: ResvgImage,
  f: number,
  minHeight: number,
): Promise<{ image: Buffer; height: number }> {
  const width = rendered.width;
  const probeHeight = rendered.height;
  const rgba = Buffer.from(rendered.pixels);
  unpremultiplyInPlace(rgba);
  let last = -1;
  scan: for (let y = probeHeight - 1; y >= 0; y--) {
    const base = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[base + x * 4 + 3] > ALPHA_SCAN_THRESHOLD) {
        last = y;
        break scan;
      }
    }
  }
  const pad = Math.round(CROP_PAD * f);
  const minH = Math.round(minHeight * f);
  const cropH = Math.max(1, Math.min(probeHeight, last + 1 + pad));
  if (cropH >= probeHeight && cropH >= minH) {
    return { image: await encodeWebp(rgba, width, cropH), height: cropH };
  }
  const height = Math.max(cropH, minH);
  const out = Buffer.alloc(height * width * 4);
  rgba.copy(out, 0, 0, cropH * width * 4);
  return { image: await encodeWebp(out, width, height), height };
}

export async function renderElement(
  el: SatoriElement,
  width: number,
  opts?: { minHeight?: number },
): Promise<RenderedImage> {
  const f = width / BASE_WIDTH;
  const probeHeight = Math.round(PROBE_HEIGHT * f);
  const minHeight = opts?.minHeight ?? MIN_HEIGHT_DEFAULT;
  const t0 = performance.now();
  const svg = await satori(el as unknown as Parameters<typeof satori>[0], {
    width,
    height: probeHeight,
    fonts: getSatoriFonts() as Font[],
  });
  const rendered = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
  }).render();
  const { image, height } = await trimPixels(rendered, f, minHeight);
  return { image, width, height, renderMs: performance.now() - t0 };
}
