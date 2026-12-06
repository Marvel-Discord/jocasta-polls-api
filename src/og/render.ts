import { performance } from "node:perf_hooks";

import { Resvg } from "@resvg/resvg-js";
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

async function trimPng(
  png: Buffer,
  width: number,
  probeHeight: number,
  f: number,
  minHeight: number,
): Promise<{ png: Buffer; height: number }> {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const ch = info.channels;
  let last = -1;
  scan: for (let y = probeHeight - 1; y >= 0; y--) {
    const base = y * width * ch;
    for (let x = 0; x < width; x++) {
      const i = base + x * ch;
      if (ch >= 4 ? data[i + 3] > ALPHA_SCAN_THRESHOLD : true) {
        last = y;
        break scan;
      }
    }
  }
  const pad = Math.round(CROP_PAD * f);
  const minH = Math.round(minHeight * f);
  const cropH = Math.max(1, Math.min(probeHeight, last + 1 + pad));
  let h = cropH;
  if (cropH >= probeHeight && h >= minH) return { png, height: h };
  let out = sharp(png);
  if (cropH < probeHeight)
    out = out.extract({ left: 0, top: 0, width, height: cropH });
  if (h < minH) {
    out = out
      .ensureAlpha()
      .extend({ bottom: minH - h, background: { r: 0, g: 0, b: 0, alpha: 0 } });
    h = minH;
  }
  return { png: await out.png().toBuffer(), height: h };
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
  const png0 = Buffer.from(
    new Resvg(svg, { fitTo: { mode: "width", value: width } }).render().asPng(),
  );
  const { png, height } = await trimPng(png0, width, probeHeight, f, minHeight);
  return { png, width, height, renderMs: performance.now() - t0 };
}
