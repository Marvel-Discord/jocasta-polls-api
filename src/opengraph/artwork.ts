import sharp from "sharp";

export interface ArtworkSlot {
  width: number;
  height: number;
  src: string | null;
  naturalAspect: number | null;
}

interface RawArtwork {
  buffer: Buffer;
  naturalWidth: number;
  naturalHeight: number;
  effectiveNaturalWidth: number;
  hasAlpha: boolean;
}

interface ArtworkRaster {
  src: string;
  width: number;
  height: number;
}

const ART_WIDTH_CAP = 2600;
const FETCH_TIMEOUT_MS = 4000;
const RAW_ARTWORK_CACHE_MAX = 6;
const RASTER_CACHE_MAX = 16;
const PORTRAIT_CLAMP_ASPECT = 1.2;
const PORTRAIT_CLAMP_HEIGHT = 620;

const rawArtworkCache = new Map<string, RawArtwork>();
const rawArtworkInflight = new Map<string, Promise<RawArtwork | null>>();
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
    const buffer = Buffer.from(await res.arrayBuffer());
    const meta = await sharp(buffer).metadata();
    const orientation = meta.orientation ?? 0;
    const dimensionsSwapped = orientation >= 5 && orientation <= 8;
    const naturalWidth = meta.width ?? 0;
    const naturalHeight = meta.height ?? 0;
    return {
      buffer,
      naturalWidth,
      naturalHeight,
      effectiveNaturalWidth: dimensionsSwapped ? naturalHeight : naturalWidth,
      hasAlpha: meta.hasAlpha === true,
    };
  } catch {
    return null;
  }
}

async function getRawImage(url: string): Promise<RawArtwork | null> {
  const hit = rawArtworkCache.get(url);
  if (hit) {
    rawArtworkCache.delete(url);
    rawArtworkCache.set(url, hit);
    return hit;
  }
  const inflight = rawArtworkInflight.get(url);
  if (inflight) return inflight;
  const pending = (async () => {
    const rawArtwork = await fetchRawImage(url);
    if (rawArtwork) {
      if (rawArtworkCache.size >= RAW_ARTWORK_CACHE_MAX) {
        const oldest = rawArtworkCache.keys().next().value;
        if (oldest !== undefined) rawArtworkCache.delete(oldest);
      }
      rawArtworkCache.set(url, rawArtwork);
    }
    return rawArtwork;
  })();
  rawArtworkInflight.set(url, pending);
  try {
    return await pending;
  } finally {
    rawArtworkInflight.delete(url);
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
  const rawArtwork = await getRawImage(url);
  if (!rawArtwork || !rawArtwork.naturalWidth || !rawArtwork.naturalHeight)
    return null;
  const target = Math.max(
    1,
    Math.min(
      Math.round(slotWidth),
      rawArtwork.effectiveNaturalWidth || 1,
      ART_WIDTH_CAP,
    ),
  );
  const pipeline = sharp(rawArtwork.buffer)
    .rotate()
    .resize({ width: target, kernel: "lanczos3" });
  const encodedBuffer = rawArtwork.hasAlpha
    ? await pipeline.png().toBuffer()
    : await pipeline.jpeg({ quality: 88 }).toBuffer();
  const encodedMetadata = await sharp(encodedBuffer).metadata();
  const encodedBase64 = encodedBuffer.toString("base64");
  const raster: ArtworkRaster = {
    src: `data:image/${
      rawArtwork.hasAlpha ? "png" : "jpeg"
    };base64,${encodedBase64}`,
    width: encodedMetadata.width ?? 0,
    height: encodedMetadata.height ?? 0,
  };
  if (rasterCache.size >= RASTER_CACHE_MAX) {
    const oldest = rasterCache.keys().next().value;
    if (oldest !== undefined) rasterCache.delete(oldest);
  }
  rasterCache.set(key, raster);
  return raster;
}

export async function prepareArtwork(
  url: string | null | undefined,
  slotWidth: number,
  scaleFactor: number,
): Promise<ArtworkSlot> {
  if (!url) return nullSlot();
  const raster = await getRaster(url, slotWidth);
  if (!raster || !raster.width || !raster.height) return nullSlot();
  const aspect = raster.width / raster.height;
  let width = slotWidth;
  let height = slotWidth / aspect;
  if (
    aspect < PORTRAIT_CLAMP_ASPECT &&
    height > PORTRAIT_CLAMP_HEIGHT * scaleFactor
  ) {
    height = PORTRAIT_CLAMP_HEIGHT * scaleFactor;
    width = height * aspect;
  }
  return {
    width: Math.round(width),
    height: Math.round(height),
    src: raster.src,
    naturalAspect: aspect,
  };
}
