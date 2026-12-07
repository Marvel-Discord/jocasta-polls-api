import { performance } from "node:perf_hooks";

import { type RenderedImage, Resvg } from "@resvg/resvg-js";
import satori, { type Font } from "satori";
import sharp from "sharp";

import { getSatoriFonts } from "@/og/fonts";

export type SatoriElement = { type: string; props: Record<string, unknown> };

export interface RenderedPng {
  png: Buffer;
  width: number;
  height: number;
  renderMs: number;
}

export const BASE_WIDTH = 1200;
const PROBE_HEIGHT = 1500;
const CROP_PAD = 36;
const MIN_HEIGHT_DEFAULT = 630;
const ALPHA_SCAN_THRESHOLD = 10;

/* resvg emits premultiplied RGBA (RGB already scaled by A/255); PNG stores straight alpha. */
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

async function trimPixels(
  rendered: RenderedImage,
  f: number,
  minHeight: number,
): Promise<{ png: Buffer; height: number }> {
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
    return { png: Buffer.from(rendered.asPng()), height: cropH };
  }
  const height = Math.max(cropH, minH);
  const out = Buffer.alloc(height * width * 4);
  rgba.copy(out, 0, 0, cropH * width * 4);
  const png = await sharp(out, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();
  return { png, height };
}

export async function renderElement(
  el: SatoriElement,
  width: number,
  opts?: { minHeight?: number },
): Promise<RenderedPng> {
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
  const { png, height } = await trimPixels(rendered, f, minHeight);
  return { png, width, height, renderMs: performance.now() - t0 };
}
