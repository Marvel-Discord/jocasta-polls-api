import type { RenderedPng } from "@/og/render";

const PNG_CACHE_BYTES = 64 * 1024 * 1024;

const pngCache = new Map<string, RenderedPng>();
export const pngInflight = new Map<string, Promise<RenderedPng>>();
let pngCacheBytes = 0;
let generation = 0;

export function invalidateOg(): void {
  generation += 1;
  pngCache.clear();
  pngCacheBytes = 0;
}

export function currentGeneration(): number {
  return generation;
}

export function pngGet(key: string): RenderedPng | null {
  const hit = pngCache.get(key);
  if (hit === undefined) return null;
  pngCache.delete(key);
  pngCache.set(key, hit);
  return hit;
}

export function pngSet(key: string, value: RenderedPng): void {
  const existing = pngCache.get(key);
  if (existing !== undefined) {
    pngCacheBytes -= existing.png.length;
    pngCache.delete(key);
  }
  pngCache.set(key, value);
  pngCacheBytes += value.png.length;
  while (pngCacheBytes > PNG_CACHE_BYTES && pngCache.size > 1) {
    const oldest = pngCache.keys().next().value;
    if (oldest === undefined) break;
    const evicted = pngCache.get(oldest);
    if (evicted === undefined) break;
    pngCacheBytes -= evicted.png.length;
    pngCache.delete(oldest);
  }
}
