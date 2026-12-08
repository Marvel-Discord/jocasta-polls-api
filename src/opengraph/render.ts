import { performance } from "node:perf_hooks";

import { Resvg, type RenderedImage as ResvgImage } from "@resvg/resvg-js";
import satori, { type Font } from "satori";
import sharp from "sharp";

import { getSatoriFonts } from "@/opengraph/fonts";

export type SatoriElement = { type: string; props: Record<string, unknown> };

export interface RenderedImage {
  image: Buffer;
  width: number;
  height: number;
  renderMs: number;
}

export const BASE_WIDTH = 1200;
const PROBE_HEIGHT = 1500;
const MIN_HEIGHT_DEFAULT = 630;
const ALPHA_SCAN_THRESHOLD = 10;

/** Single quality knob for the served WebP artifacts (text-heavy cards stay crisp at 90). */
export const OPEN_GRAPH_WEBP_QUALITY = 90;

/* resvg emits premultiplied RGBA (RGB already scaled by A/255); WebP stores straight alpha. */
function unpremultiplyInPlace(rgba: Buffer): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const alpha = rgba[i + 3];
    if (alpha > 0 && alpha < 255) {
      rgba[i] = Math.round((rgba[i] * 255) / alpha);
      rgba[i + 1] = Math.round((rgba[i + 1] * 255) / alpha);
      rgba[i + 2] = Math.round((rgba[i + 2] * 255) / alpha);
    }
  }
}

async function encodeWebp(
  rgba: Buffer,
  width: number,
  height: number,
): Promise<Buffer> {
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .webp({ quality: OPEN_GRAPH_WEBP_QUALITY })
    .toBuffer();
}

async function trimPixels(
  rendered: ResvgImage,
  scaleFactor: number,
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
  const scaledMinHeight = Math.round(minHeight * scaleFactor);
  const contentHeight = Math.max(1, last + 1);
  if (contentHeight >= probeHeight && contentHeight >= scaledMinHeight) {
    return {
      image: await encodeWebp(rgba, width, contentHeight),
      height: contentHeight,
    };
  }
  const height = Math.max(contentHeight, scaledMinHeight);
  const out = Buffer.alloc(height * width * 4);
  rgba.copy(out, 0, 0, contentHeight * width * 4);
  return { image: await encodeWebp(out, width, height), height };
}

export async function renderElement(
  el: SatoriElement,
  width: number,
  opts?: { minHeight?: number },
): Promise<RenderedImage> {
  const scaleFactor = width / BASE_WIDTH;
  const probeHeight = Math.round(PROBE_HEIGHT * scaleFactor);
  const minHeight = opts?.minHeight ?? MIN_HEIGHT_DEFAULT;
  const renderStart = performance.now();
  const svg = await satori(el as unknown as Parameters<typeof satori>[0], {
    width,
    height: probeHeight,
    fonts: getSatoriFonts() as Font[],
  });
  const rendered = new Resvg(svg, {
    fitTo: { mode: "width", value: width },
  }).render();
  const { image, height } = await trimPixels(rendered, scaleFactor, minHeight);
  return { image, width, height, renderMs: performance.now() - renderStart };
}
