import type { RenderedImage } from "@/opengraph/render";

const OPEN_GRAPH_CACHE_BYTES = 64 * 1024 * 1024;

const openGraphCache = new Map<string, RenderedImage>();
export const openGraphCacheInflight = new Map<string, Promise<RenderedImage>>();
let openGraphCacheBytes = 0;
let generation = 0;

export function invalidateOpenGraphCache(): void {
  generation += 1;
  openGraphCache.clear();
  openGraphCacheBytes = 0;
}

export function currentGeneration(): number {
  return generation;
}

export function openGraphCacheGet(key: string): RenderedImage | null {
  const hit = openGraphCache.get(key);
  if (hit === undefined) return null;
  openGraphCache.delete(key);
  openGraphCache.set(key, hit);
  return hit;
}

export function openGraphCacheSet(key: string, value: RenderedImage): void {
  const existing = openGraphCache.get(key);
  if (existing !== undefined) {
    openGraphCacheBytes -= existing.image.length;
    openGraphCache.delete(key);
  }
  openGraphCache.set(key, value);
  openGraphCacheBytes += value.image.length;
  while (
    openGraphCacheBytes > OPEN_GRAPH_CACHE_BYTES &&
    openGraphCache.size > 1
  ) {
    const oldest = openGraphCache.keys().next().value;
    if (oldest === undefined) break;
    const evicted = openGraphCache.get(oldest);
    if (evicted === undefined) break;
    openGraphCacheBytes -= evicted.image.length;
    openGraphCache.delete(oldest);
  }
}
