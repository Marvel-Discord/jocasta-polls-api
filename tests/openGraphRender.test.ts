// tests/openGraphRender.test.ts
import { afterEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { getSatoriFonts } from "@/opengraph/fonts";
import { getLogoSrc } from "@/opengraph/logo";
import { prepareArtwork } from "@/opengraph/artwork";
import { renderElement, type SatoriElement } from "@/opengraph/render";

async function rectOnTransparency(
  width: number,
  height: number,
  fillRows: number,
): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < fillRows; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = 255;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 255;
    }
  }
  return sharp(data, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}

async function opaqueJpeg(
  width: number,
  height: number,
  orientation?: number,
): Promise<Buffer> {
  const data = Buffer.alloc(width * height * 3, 160);
  let pipeline = sharp(data, { raw: { width, height, channels: 3 } });
  if (orientation) pipeline = pipeline.withMetadata({ orientation });
  return pipeline.jpeg().toBuffer();
}

function stubFetch(body: Buffer) {
  const mock = vi.fn(async () => new Response(body));
  vi.stubGlobal("fetch", mock);
  return mock;
}

async function decodeSlotSrc(slot: { src: string | null }) {
  if (slot.src === null) throw new Error("expected embedded artwork src");
  const buf = Buffer.from(slot.src.slice(slot.src.indexOf(",") + 1), "base64");
  return sharp(buf).metadata();
}

function solidElement(width: number, height: number): SatoriElement {
  return {
    type: "div",
    props: { style: { display: "flex", width, height, background: "#e03131" } },
  };
}

function imageElement(
  png: Buffer,
  width: number,
  height: number,
): SatoriElement {
  return {
    type: "div",
    props: {
      style: { display: "flex", width, height },
      children: [
        {
          type: "img",
          props: {
            src: `data:image/png;base64,${png.toString("base64")}`,
            style: { width, height },
          },
        },
      ],
    },
  };
}

async function decodedDims(image: Buffer) {
  const meta = await sharp(image).metadata();
  return { width: meta.width, height: meta.height };
}

async function pixelReader(image: Buffer) {
  const { data, info } = await sharp(image)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return (x: number, y: number) => {
    const i = (y * info.width + x) * info.channels;
    // vips drops a fully-opaque alpha plane; report synthesized opaque alpha then
    const alpha = info.channels === 4 ? data[i + 3] : 255;
    return [data[i], data[i + 1], data[i + 2], alpha] as const;
  };
}

const NULL_SLOT = { width: 0, height: 0, src: null, naturalAspect: null };

describe("OpenGraph assets", () => {
  it("registers four static Mona Sans instances", () => {
    const fonts = getSatoriFonts();
    expect(fonts.map((font) => `${font.name}:${font.weight}`).sort()).toEqual([
      "Mona Sans Expanded:700",
      "Mona Sans:400",
      "Mona Sans:600",
      "Mona Sans:800",
    ]);
    for (const font of fonts) expect(font.data.length).toBeGreaterThan(50000);
  });

  it("logo mark rasterizes recoloured with transparent M cutouts", async () => {
    const src = await getLogoSrc("#ff7f00");
    expect(src.startsWith("data:image/png;base64,")).toBe(true);
    const png = Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
    const { data, info } = await sharp(png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([160, 160]);
    const px = (x: number, y: number) => {
      const i = (y * info.width + x) * 4;
      return [data[i], data[i + 1], data[i + 2], data[i + 3]];
    };
    expect(px(20, 20)).toEqual([255, 127, 0, 255]); // body left of the M
    expect(px(127, 80)).toEqual([255, 127, 0, 255]); // body right of the M
    expect(px(53, 47)[3]).toBe(0); // M left stroke cutout
    expect(px(107, 47)[3]).toBe(0); // M right stroke cutout
    expect(px(80, 47)).toEqual([255, 127, 0, 255]); // notch between strokes
    expect(px(155, 155)).toEqual([255, 127, 0, 255]); // corner accent
    expect(px(159, 159)[3]).toBe(0); // beyond the accent's corner arc
    expect(px(1, 1)[3]).toBe(0); // corner alpha 0
    expect(px(158, 1)[3]).toBe(0);
    expect(px(1, 158)[3]).toBe(0);
  });
});

describe("OpenGraph artwork pipeline", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("null or undefined url yields a null slot", async () => {
    await expect(prepareArtwork(null, 1200, 1)).resolves.toEqual(NULL_SLOT);
    await expect(prepareArtwork(undefined, 1200, 1)).resolves.toEqual(
      NULL_SLOT,
    );
  });

  it("opaque source embeds as jpeg at natural width without upscaling", async () => {
    const url = "https://img.test/jpeg-800.jpg";
    const mock = stubFetch(await opaqueJpeg(800, 600));
    const slot = await prepareArtwork(url, 2000, 2000 / 1200);
    expect(slot.src?.startsWith("data:image/jpeg;base64,")).toBe(true);
    const meta = await decodeSlotSrc(slot);
    expect([meta.width, meta.height]).toEqual([800, 600]);
    expect(slot.width).toBe(2000);
    expect(slot.height).toBe(1500);
    expect(slot.naturalAspect).toBe(800 / 600);
    expect(mock).toHaveBeenCalledTimes(1);
    expect(mock).toHaveBeenCalledWith(
      url,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });

  it("alpha source embeds as png resized to min(slotWidth, naturalWidth)", async () => {
    const mock = stubFetch(await rectOnTransparency(600, 400, 200));
    const slot = await prepareArtwork("https://img.test/alpha-600.png", 500, 1);
    expect(slot.src?.startsWith("data:image/png;base64,")).toBe(true);
    const meta = await decodeSlotSrc(slot);
    expect([meta.width, meta.height]).toEqual([500, 333]);
    expect(slot.width).toBe(500);
    expect(slot.height).toBe(333);
    expect(slot.naturalAspect).toBe(500 / 333);
    expect(mock).toHaveBeenCalledTimes(1);
  });

  it("portrait clamp caps height at 620f and narrows the slot", async () => {
    stubFetch(await rectOnTransparency(600, 1000, 500));
    const slot = await prepareArtwork(
      "https://img.test/portrait-600.png",
      1200,
      1,
    );
    const meta = await decodeSlotSrc(slot);
    expect([meta.width, meta.height]).toEqual([600, 1000]);
    expect(slot.naturalAspect).toBe(0.6);
    expect(slot.width).toBe(372);
    expect(slot.height).toBe(620);
  });

  it("fetch not-ok yields a null slot", async () => {
    const mock = vi.fn(async () => new Response(null, { status: 404 }));
    vi.stubGlobal("fetch", mock);
    await expect(
      prepareArtwork("https://img.test/not-ok.png", 800, 1),
    ).resolves.toEqual(NULL_SLOT);
  });

  it("fetch rejection yields a null slot", async () => {
    const mock = vi.fn(async () => {
      throw new Error("network down");
    });
    vi.stubGlobal("fetch", mock);
    await expect(
      prepareArtwork("https://img.test/throw.png", 800, 1),
    ).resolves.toEqual(NULL_SLOT);
  });

  it("raw artwork is fetched once across different slot widths", async () => {
    const mock = stubFetch(await opaqueJpeg(1600, 900));
    const url = "https://img.test/shared-1600.jpg";
    const wide = await prepareArtwork(url, 800, 1);
    const narrow = await prepareArtwork(url, 400, 1);
    expect(mock).toHaveBeenCalledTimes(1);
    expect([wide.width, wide.height]).toEqual([800, 450]);
    expect([narrow.width, narrow.height]).toEqual([400, 225]);
    const wideMeta = await decodeSlotSrc(wide);
    const narrowMeta = await decodeSlotSrc(narrow);
    expect([wideMeta.width, wideMeta.height]).toEqual([800, 450]);
    expect([narrowMeta.width, narrowMeta.height]).toEqual([400, 225]);
    expect(wide.src).not.toBe(narrow.src);
  });

  it("exif orientation swap drives resize from effective width", async () => {
    stubFetch(await opaqueJpeg(600, 1000, 6));
    const slot = await prepareArtwork(
      "https://img.test/orientation-6.jpg",
      500,
      1,
    );
    expect(slot.src?.startsWith("data:image/jpeg;base64,")).toBe(true);
    const meta = await decodeSlotSrc(slot);
    expect([meta.width, meta.height]).toEqual([500, 300]);
    expect(slot.naturalAspect).toBe(5 / 3);
    expect(slot.width).toBe(500);
    expect(slot.height).toBe(300);
  });

  it("slow artwork source is aborted by the 4s fetch timeout", async () => {
    const mock = vi.fn((_url: string, init: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => {
          reject(new Error("timed out"));
        });
      });
    });
    vi.stubGlobal("fetch", mock);
    const t0 = performance.now();
    const slot = await prepareArtwork("https://img.test/hang.png", 800, 1);
    expect(slot).toEqual(NULL_SLOT);
    expect(performance.now() - t0).toBeGreaterThanOrEqual(3500);
  }, 15000);
});

describe("OpenGraph probe-and-crop render engine", () => {
  it("crops a fixed-size element to its exact content height", async () => {
    const result = await renderElement(solidElement(1000, 400), 1000, {
      minHeight: 0,
    });
    expect(result.width).toBe(1000);
    expect(result.height).toBe(400);
    await expect(decodedDims(result.image)).resolves.toEqual({
      width: 1000,
      height: 400,
    });
    expect(Number.isFinite(result.renderMs)).toBe(true);
    expect(result.renderMs).toBeGreaterThanOrEqual(0);
  });

  it("renders the same element to byte-identical WebP twice", async () => {
    const el = solidElement(1000, 400);
    const first = await renderElement(el, 1000, { minHeight: 0 });
    const second = await renderElement(el, 1000, { minHeight: 0 });
    expect(first.image.equals(second.image)).toBe(true);
  });

  it("alpha scan trims transparent rows below embedded image content", async () => {
    const png = await rectOnTransparency(1000, 400, 200);
    const result = await renderElement(imageElement(png, 1000, 400), 1000, {
      minHeight: 0,
    });
    expect(result.height).toBe(200);
    await expect(decodedDims(result.image)).resolves.toEqual({
      width: 1000,
      height: 200,
    });
    const px = await pixelReader(result.image);
    expect(px(500, 10)[3]).toBe(255);
    expect(px(500, 10)[0]).toBeGreaterThan(px(500, 10)[1]);
    expect(px(500, 199)[3]).toBe(255);
  });

  it("element filling the probe height passes through uncropped", async () => {
    const result = await renderElement(solidElement(1200, 1500), 1200);
    expect(result.width).toBe(1200);
    expect(result.height).toBe(1500);
    await expect(decodedDims(result.image)).resolves.toEqual({
      width: 1200,
      height: 1500,
    });
    const px = await pixelReader(result.image);
    expect(px(600, 1499)[3]).toBe(255);
  });

  it("min-height floor pads to exactly minHeight at scaleFactor=1", async () => {
    const result = await renderElement(solidElement(1200, 200), 1200, {
      minHeight: 500,
    });
    expect(result.height).toBe(500);
    await expect(decodedDims(result.image)).resolves.toEqual({
      width: 1200,
      height: 500,
    });
    const px = await pixelReader(result.image);
    expect(px(600, 100)[3]).toBe(255);
    expect(px(600, 480)[3]).toBe(0);
  });

  it("default min-height floor is 630 base units", async () => {
    const result = await renderElement(solidElement(1200, 200), 1200);
    expect(result.height).toBe(630);
    await expect(decodedDims(result.image)).resolves.toEqual({
      width: 1200,
      height: 630,
    });
    const px = await pixelReader(result.image);
    expect(px(600, 500)[3]).toBe(0);
  });

  it("min-height floor scales with scaleFactor", async () => {
    const result = await renderElement(solidElement(600, 200), 600, {
      minHeight: 500,
    });
    expect(result.height).toBe(250);
    await expect(decodedDims(result.image)).resolves.toEqual({
      width: 600,
      height: 250,
    });
  });

  it("content taller than the floor is not padded", async () => {
    const result = await renderElement(solidElement(1200, 800), 1200, {
      minHeight: 630,
    });
    expect(result.height).toBe(800);
    await expect(decodedDims(result.image)).resolves.toEqual({
      width: 1200,
      height: 800,
    });
    const px = await pixelReader(result.image);
    expect(px(600, 799)[3]).toBe(255);
  });
});
