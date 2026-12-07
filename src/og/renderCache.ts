import type { RenderedImage } from "@/og/render";

const OG_CACHE_BYTES = 64 * 1024 * 1024;

const ogCache = new Map<string, RenderedImage>();
export const ogInflight = new Map<string, Promise<RenderedImage>>();
let ogCacheBytes = 0;
let generation = 0;

export function invalidateOg(): void {
  generation += 1;
  ogCache.clear();
  ogCacheBytes = 0;
}

export function currentGeneration(): number {
  return generation;
}

export function ogGet(key: string): RenderedImage | null {
  const hit = ogCache.get(key);
  if (hit === undefined) return null;
  ogCache.delete(key);
  ogCache.set(key, hit);
  return hit;
}

export function ogSet(key: string, value: RenderedImage): void {
  const existing = ogCache.get(key);
  if (existing !== undefined) {
    ogCacheBytes -= existing.image.length;
    ogCache.delete(key);
  }
  ogCache.set(key, value);
  ogCacheBytes += value.image.length;
  while (ogCacheBytes > OG_CACHE_BYTES && ogCache.size > 1) {
    const oldest = ogCache.keys().next().value;
    if (oldest === undefined) break;
    const evicted = ogCache.get(oldest);
    if (evicted === undefined) break;
    ogCacheBytes -= evicted.image.length;
    ogCache.delete(oldest);
  }
}
