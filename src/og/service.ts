import { prisma } from "@/client";
import config from "@/config";
import { prepareArtwork } from "@/og/artwork";
import {
  type OgHomeInput,
  type OgListEntry,
  type OgListInput,
  type OgPollInput,
  buildBrandFallbackElement,
  buildHomeCardElement,
  buildListCardElement,
  buildPollCardElement,
  cardContentWidth,
} from "@/og/cards";
import { BASE_WIDTH, type RenderedPng, renderElement } from "@/og/render";
import { getPolls } from "@/services/pollReadService";
import { computePublished } from "@/services/pollSerializer";
import { getTagById } from "@/services/tagService";
import { OrderDir, OrderType, type Poll, type Tag } from "@/types";

export type OgOrder = OgListInput["order"];
export type OgRenderInput = OgPollInput | OgListInput | OgHomeInput;
export type OgKind = "poll" | "search" | "tag" | "home" | "brand";

export type {
  OgHomeInput,
  OgListEntry,
  OgListInput,
  OgPollInput,
} from "@/og/cards";

export interface OgListParams {
  search?: string;
  tag?: number;
  order: OgOrder;
}

const NEW_WINDOW_MS = 48 * 3600 * 1000;
const LIST_LIMIT = 5;
const HOME_LIMIT = 6;
const PNG_CACHE_BYTES = 64 * 1024 * 1024;

const ORDER_MAP: Record<OgOrder, { order: OrderType; orderDir: OrderDir }> = {
  newest: { order: OrderType.Time, orderDir: OrderDir.Desc },
  oldest: { order: OrderType.Time, orderDir: OrderDir.Asc },
  most_votes: { order: OrderType.Votes, orderDir: OrderDir.Desc },
  least_votes: { order: OrderType.Votes, orderDir: OrderDir.Asc },
};

function isNewWithin48h(startTime: Date | null): boolean {
  if (startTime === null) return false;
  const age = Date.now() - startTime.getTime();
  return age >= 0 && age < NEW_WINDOW_MS;
}

function ogTagInfo(tag: Tag): OgPollInput["tag"] {
  return { name: tag.name, colour: tag.colour };
}

function toOgListEntry(poll: Poll): OgListEntry {
  return {
    id: poll.id,
    question: poll.question,
    tag: poll.tag_data ? ogTagInfo(poll.tag_data) : null,
    totalVotes: poll.total_votes,
  };
}

function toOgPollInput(poll: Poll): OgPollInput {
  return {
    id: poll.id,
    question: poll.question,
    showQuestion: poll.show_question,
    tag: poll.tag_data ? ogTagInfo(poll.tag_data) : null,
    num: poll.num,
    totalVotes: poll.total_votes,
    image: poll.image,
    isNew: isNewWithin48h(poll.start_time),
  };
}

export async function getOgPoll(id: number): Promise<OgPollInput | null> {
  const poll = await prisma.poll.findUnique({ where: { id } });
  if (poll === null || !computePublished(poll)) return null;
  const [tag, totalVotes] = await Promise.all([
    getTagById(poll.tag),
    prisma.vote.count({ where: { poll_id: id } }),
  ]);
  return {
    id: poll.id,
    question: poll.question,
    showQuestion: poll.show_question,
    tag: tag ? ogTagInfo(tag) : null,
    num: poll.num,
    totalVotes,
    image: poll.image,
    isNew: isNewWithin48h(poll.start_time),
  };
}

async function resolveOgTag(tagId: number): Promise<OgPollInput["tag"]> {
  const tag = await getTagById(tagId);
  return tag ? ogTagInfo(tag) : { name: `#${tagId}`, colour: null };
}

export async function getOgList({
  search,
  tag,
  order,
}: OgListParams): Promise<OgListInput | null> {
  const mapped = ORDER_MAP[order];
  const { data, meta } = await getPolls({
    guildId: config.guildId,
    published: true,
    ...(search ? { search } : {}),
    ...(tag !== undefined ? { tag } : {}),
    page: 1,
    limit: LIST_LIMIT,
    order: mapped.order,
    orderDir: mapped.orderDir,
  });
  const tagInfo = tag === undefined ? undefined : await resolveOgTag(tag);
  return {
    mode: search ? "search" : "tag",
    ...(search ? { query: search } : {}),
    ...(tagInfo ? { tag: tagInfo } : {}),
    order,
    total: meta.total,
    entries: data.map(toOgListEntry),
  };
}

export async function getOgHome(): Promise<OgHomeInput | null> {
  try {
    const { data } = await getPolls({
      guildId: config.guildId,
      published: true,
      page: 1,
      limit: HOME_LIMIT,
      order: OrderType.Time,
      orderDir: OrderDir.Desc,
    });
    if (data.length === 0) return null;
    return {
      featured: toOgPollInput(data[0]),
      recent: data.slice(1).map(toOgListEntry),
    };
  } catch {
    return null;
  }
}

function ogCacheKey(
  kind: OgKind,
  input: OgRenderInput | null,
  width: number,
): string {
  if (kind === "poll") return `poll:${(input as OgPollInput).id}:w${width}`;
  if (kind === "search") {
    const list = input as OgListInput;
    return `search:${list.query ?? ""}:${list.order}:${list.tag?.name ?? "-"}:w${width}`;
  }
  if (kind === "tag") {
    const list = input as OgListInput;
    return `tag:${list.tag?.name ?? "-"}:${list.order}:w${width}`;
  }
  if (kind === "home") return `home:w${width}`;
  return `brand:w${width}`;
}

async function renderOgUncached(
  kind: OgKind,
  input: OgRenderInput | null,
  width: number,
): Promise<RenderedPng> {
  const f = width / BASE_WIDTH;
  if (kind === "poll") {
    const poll = input as OgPollInput;
    const art = await prepareArtwork(poll.image, cardContentWidth(width), f);
    return renderElement(buildPollCardElement(poll, f, art), width);
  }
  if (kind === "home") {
    const home = input as OgHomeInput;
    const art = await prepareArtwork(
      home.featured.image,
      cardContentWidth(width),
      f,
    );
    return renderElement(buildHomeCardElement(home, f, art), width, {
      minHeight: 0,
    });
  }
  if (kind === "brand") {
    return renderElement(buildBrandFallbackElement(f), width, {
      minHeight: 0,
    });
  }
  return renderElement(buildListCardElement(input as OgListInput, f), width, {
    minHeight: 0,
  });
}

const pngCache = new Map<string, RenderedPng>();
const pngInflight = new Map<string, Promise<RenderedPng>>();
let pngCacheBytes = 0;

function pngGet(key: string): RenderedPng | null {
  const hit = pngCache.get(key);
  if (hit === undefined) return null;
  pngCache.delete(key);
  pngCache.set(key, hit);
  return hit;
}

function pngSet(key: string, value: RenderedPng): void {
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

export async function renderOg(
  kind: OgKind,
  input: OgRenderInput | null,
  width: number,
): Promise<RenderedPng> {
  const key = ogCacheKey(kind, input, width);
  const hit = pngGet(key);
  if (hit !== null) return hit;
  const pending = pngInflight.get(key);
  if (pending !== undefined) return pending;
  const rendering = renderOgUncached(kind, input, width);
  pngInflight.set(key, rendering);
  try {
    const rendered = await rendering;
    pngSet(key, rendered);
    return rendered;
  } finally {
    pngInflight.delete(key);
  }
}
