import sharp from "sharp";

export interface ArtworkSlot {
  width: number;
  height: number;
  src: string | null;
  naturalAspect: number | null;
}

interface RawArtwork {
  buf: Buffer;
  natW: number;
  natH: number;
  natWEff: number;
  hasAlpha: boolean;
}

interface ArtworkRaster {
  src: string;
  width: number;
  height: number;
}

const ART_WIDTH_CAP = 2600;
const FETCH_TIMEOUT_MS = 4000;
const RAW_CACHE_MAX = 6;
const RASTER_CACHE_MAX = 16;
const PORTRAIT_CLAMP_ASPECT = 1.2;
const PORTRAIT_CLAMP_HEIGHT = 620;

const rawArtCache = new Map<string, RawArtwork>();
const rawArtInflight = new Map<string, Promise<RawArtwork | null>>();
const rasterCache = new Map<string, ArtworkRaster>();

function nullSlot(): ArtworkSlot {
  return { width: 0, height: 0, src: null, naturalAspect: null };
}

async function fetchRawImage(url: string): Promise<RawArtwork | null> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buf).metadata();
    const orientation = meta.orientation ?? 0;
    const swap = orientation >= 5 && orientation <= 8;
    const natW = meta.width ?? 0;
    const natH = meta.height ?? 0;
    return {
      buf,
      natW,
      natH,
      natWEff: swap ? natH : natW,
      hasAlpha: meta.hasAlpha === true,
    };
  } catch {
    return null;
  }
}

async function getRawImage(url: string): Promise<RawArtwork | null> {
  const hit = rawArtCache.get(url);
  if (hit) {
    rawArtCache.delete(url);
    rawArtCache.set(url, hit);
    return hit;
  }
  const inflight = rawArtInflight.get(url);
  if (inflight) return inflight;
  const p = (async () => {
    const rec = await fetchRawImage(url);
    if (rec) {
      if (rawArtCache.size >= RAW_CACHE_MAX) {
        const oldest = rawArtCache.keys().next().value;
        if (oldest !== undefined) rawArtCache.delete(oldest);
      }
      rawArtCache.set(url, rec);
    }
    return rec;
  })();
  rawArtInflight.set(url, p);
  try {
    return await p;
  } finally {
    rawArtInflight.delete(url);
  }
}

async function getRaster(
  url: string,
  slotWidth: number,
): Promise<ArtworkRaster | null> {
  const key = `${url}|${Math.round(slotWidth)}`;
  const hit = rasterCache.get(key);
  if (hit) {
    rasterCache.delete(key);
    rasterCache.set(key, hit);
    return hit;
  }
  const raw = await getRawImage(url);
  if (!raw || !raw.natW || !raw.natH) return null;
  const target = Math.max(
    1,
    Math.min(Math.round(slotWidth), raw.natWEff || 1, ART_WIDTH_CAP),
  );
  const pipeline = sharp(raw.buf)
    .rotate()
    .resize({ width: target, kernel: "lanczos3" });
  const out = raw.hasAlpha
    ? await pipeline.png().toBuffer()
    : await pipeline.jpeg({ quality: 88 }).toBuffer();
  const meta = await sharp(out).metadata();
  const encoded = out.toString("base64");
  const rec: ArtworkRaster = {
    src: `data:image/${raw.hasAlpha ? "png" : "jpeg"};base64,${encoded}`,
    width: meta.width ?? 0,
    height: meta.height ?? 0,
  };
  if (rasterCache.size >= RASTER_CACHE_MAX) {
    const oldest = rasterCache.keys().next().value;
    if (oldest !== undefined) rasterCache.delete(oldest);
  }
  rasterCache.set(key, rec);
  return rec;
}

export async function prepareArtwork(
  url: string | null | undefined,
  slotWidth: number,
  f: number,
): Promise<ArtworkSlot> {
  if (!url) return nullSlot();
  const art = await getRaster(url, slotWidth);
  if (!art || !art.width || !art.height) return nullSlot();
  const aspect = art.width / art.height;
  let width = slotWidth;
  let height = slotWidth / aspect;
  if (aspect < PORTRAIT_CLAMP_ASPECT && height > PORTRAIT_CLAMP_HEIGHT * f) {
    height = PORTRAIT_CLAMP_HEIGHT * f;
    width = height * aspect;
  }
  return {
    width: Math.round(width),
    height: Math.round(height),
    src: art.src,
    naturalAspect: aspect,
  };
}
