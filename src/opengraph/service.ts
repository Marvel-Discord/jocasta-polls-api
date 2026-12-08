import { prisma } from "@/client";
import config from "@/config";
import { moduleLogger } from "@/logger";
import { prepareArtwork } from "@/opengraph/artwork";
import {
  type OpenGraphHomeInput,
  type OpenGraphListEntry,
  type OpenGraphListInput,
  type OpenGraphPollInput,
  buildBrandFallbackElement,
  buildHomeCardElement,
  buildListCardElement,
  buildPollCardElement,
  cardContentWidth,
} from "@/opengraph/cards";
import {
  BASE_WIDTH,
  type RenderedImage,
  renderElement,
} from "@/opengraph/render";
import {
  currentGeneration,
  openGraphCacheGet,
  openGraphCacheInflight,
  openGraphCacheSet,
} from "@/opengraph/renderCache";
import { getPolls } from "@/services/pollReadService";
import { computePublished } from "@/services/pollSerializer";
import { getTagById } from "@/services/tagService";
import { OrderDir, OrderType, type Poll, type Tag } from "@/types";

export type OpenGraphOrder = OpenGraphListInput["order"];
export type OpenGraphRenderInput =
  | OpenGraphPollInput
  | OpenGraphListInput
  | OpenGraphHomeInput;
export type OpenGraphRenderResult = RenderedImage & {
  cacheTtlSeconds: number;
};
export type OpenGraphKind = "poll" | "search" | "tag" | "home" | "brand";

export type {
  OpenGraphHomeInput,
  OpenGraphListEntry,
  OpenGraphListInput,
  OpenGraphPollInput,
} from "@/opengraph/cards";

export interface OpenGraphListParams {
  search?: string;
  tag?: number;
  order: OpenGraphOrder;
}

const NEW_WINDOW_MS = 48 * 3600 * 1000;
const LIST_LIMIT = 5;
const HOME_LIMIT = 6;
const TWO_HOURS_MS = 2 * 3600 * 1000;
const ONE_DAY_MS = 24 * 3600 * 1000;
const ONE_WEEK_MS = 7 * 24 * 3600 * 1000;
const HOME_TTL_CAP_SECONDS = 43200;

const logger = moduleLogger("opengraph");

/** The single pixel width the OpenGraph routes serve cards at. */
export const OPEN_GRAPH_RENDER_WIDTH = 2000;

const ORDER_MAP: Record<
  OpenGraphOrder,
  { order: OrderType; orderDir: OrderDir }
> = {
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

export function openGraphCacheTtlSeconds(
  startTimes: (Date | null)[],
  cap?: number,
  now: Date = new Date(),
): number {
  let minAgeMs: number | null = null;
  for (const startTime of startTimes) {
    if (startTime === null) continue;
    const age = now.getTime() - startTime.getTime();
    if (minAgeMs === null || age < minAgeMs) minAgeMs = age;
  }
  let ttl = 86400;
  if (minAgeMs !== null && minAgeMs < ONE_WEEK_MS) {
    if (minAgeMs < TWO_HOURS_MS) ttl = 300;
    else if (minAgeMs < ONE_DAY_MS) ttl = 900;
    else ttl = 7200;
  }
  return cap === undefined ? ttl : Math.min(ttl, cap);
}

function openGraphStartTimes(
  kind: OpenGraphKind,
  input: OpenGraphRenderInput | null,
): (Date | null)[] {
  if (input === null) return [];
  if (kind === "poll") return [(input as OpenGraphPollInput).startTime];
  if (kind === "home") {
    const home = input as OpenGraphHomeInput;
    return [
      home.featured.startTime,
      ...home.recent.map((entry) => entry.startTime),
    ];
  }
  if (kind === "brand") return [];
  return (input as OpenGraphListInput).entries.map((entry) => entry.startTime);
}

function openGraphTagInfo(tag: Tag): OpenGraphPollInput["tag"] {
  return { name: tag.name, colour: tag.colour };
}

function toOpenGraphListEntry(poll: Poll): OpenGraphListEntry {
  return {
    id: poll.id,
    question: poll.question,
    tag: poll.tag_data ? openGraphTagInfo(poll.tag_data) : null,
    totalVotes: poll.total_votes,
    startTime: poll.start_time,
  };
}

function toOpenGraphPollInput(poll: Poll): OpenGraphPollInput {
  return {
    id: poll.id,
    question: poll.question,
    showQuestion: poll.show_question,
    tag: poll.tag_data ? openGraphTagInfo(poll.tag_data) : null,
    num: poll.num,
    totalVotes: poll.total_votes,
    image: poll.image,
    isNew: isNewWithin48h(poll.start_time),
    startTime: poll.start_time,
  };
}

export async function getOpenGraphPoll(
  id: number,
): Promise<OpenGraphPollInput | null> {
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
    tag: tag ? openGraphTagInfo(tag) : null,
    num: poll.num,
    totalVotes,
    image: poll.image,
    isNew: isNewWithin48h(poll.start_time),
    startTime: poll.start_time,
  };
}

async function resolveOpenGraphTag(
  tagId: number,
): Promise<OpenGraphPollInput["tag"]> {
  const tag = await getTagById(tagId);
  return tag ? openGraphTagInfo(tag) : { name: `#${tagId}`, colour: null };
}

export async function getOpenGraphList({
  search,
  tag,
  order,
}: OpenGraphListParams): Promise<OpenGraphListInput | null> {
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
  const tagInfo =
    tag === undefined ? undefined : await resolveOpenGraphTag(tag);
  return {
    mode: search ? "search" : "tag",
    ...(search ? { query: search } : {}),
    ...(tagInfo ? { tag: tagInfo } : {}),
    order,
    total: meta.total,
    entries: data.map(toOpenGraphListEntry),
  };
}

export async function getOpenGraphHome(): Promise<OpenGraphHomeInput | null> {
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
      featured: toOpenGraphPollInput(data[0]),
      recent: data.slice(1).map(toOpenGraphListEntry),
    };
  } catch {
    return null;
  }
}

function openGraphCacheKey(
  kind: OpenGraphKind,
  input: OpenGraphRenderInput | null,
  width: number,
): string {
  if (kind === "poll")
    return `poll:${(input as OpenGraphPollInput).id}:w${width}`;
  if (kind === "search") {
    const list = input as OpenGraphListInput;
    return `search:${list.query ?? ""}:${list.order}:${list.tag?.name ?? "-"}:w${width}`;
  }
  if (kind === "tag") {
    const list = input as OpenGraphListInput;
    return `tag:${list.tag?.name ?? "-"}:${list.order}:w${width}`;
  }
  if (kind === "home") return `home:w${width}`;
  return `brand:w${width}`;
}

async function renderOpenGraphUncached(
  kind: OpenGraphKind,
  input: OpenGraphRenderInput | null,
  width: number,
): Promise<RenderedImage> {
  const scaleFactor = width / BASE_WIDTH;
  if (kind === "poll") {
    const poll = input as OpenGraphPollInput;
    const art = await prepareArtwork(
      poll.image,
      cardContentWidth(width),
      scaleFactor,
    );
    return renderElement(buildPollCardElement(poll, scaleFactor, art), width);
  }
  if (kind === "home") {
    const home = input as OpenGraphHomeInput;
    const art = await prepareArtwork(
      home.featured.image,
      cardContentWidth(width),
      scaleFactor,
    );
    return renderElement(buildHomeCardElement(home, scaleFactor, art), width, {
      minHeight: 0,
    });
  }
  if (kind === "brand") {
    return renderElement(buildBrandFallbackElement(scaleFactor), width, {
      minHeight: 0,
    });
  }
  return renderElement(
    buildListCardElement(input as OpenGraphListInput, scaleFactor),
    width,
    {
      minHeight: 0,
    },
  );
}

export { invalidateOpenGraphCache } from "@/opengraph/renderCache";

async function renderOpenGraphCached(
  kind: OpenGraphKind,
  input: OpenGraphRenderInput | null,
  width: number,
): Promise<RenderedImage> {
  const key = openGraphCacheKey(kind, input, width);
  const hit = openGraphCacheGet(key);
  if (hit !== null) return hit;
  const gen = currentGeneration();
  const inflightKey = `${key}:g${gen}`;
  const pending = openGraphCacheInflight.get(inflightKey);
  if (pending !== undefined) return pending;
  const rendering = renderOpenGraphUncached(kind, input, width);
  openGraphCacheInflight.set(inflightKey, rendering);
  try {
    const rendered = await rendering;
    if (gen === currentGeneration()) openGraphCacheSet(key, rendered);
    return rendered;
  } finally {
    openGraphCacheInflight.delete(inflightKey);
  }
}

export async function renderOpenGraph(
  kind: OpenGraphKind,
  input: OpenGraphRenderInput | null,
  width: number,
): Promise<OpenGraphRenderResult> {
  const cacheTtlSeconds = openGraphCacheTtlSeconds(
    openGraphStartTimes(kind, input),
    kind === "home" ? HOME_TTL_CAP_SECONDS : undefined,
  );
  const rendered = await renderOpenGraphCached(kind, input, width);
  return { ...rendered, cacheTtlSeconds };
}

/**
 * Fire-and-forget cache pre-warm after a poll write: renders the poll
 * card and the home graphic so the next OG fetch is a cache hit.
 * Failures are logged here and never reach the write path.
 */
export function warmOpenGraph(pollId: number): void {
  void (async () => {
    const poll = await getOpenGraphPoll(pollId);
    if (poll !== null)
      await renderOpenGraph("poll", poll, OPEN_GRAPH_RENDER_WIDTH);
    const home = await getOpenGraphHome();
    if (home !== null)
      await renderOpenGraph("home", home, OPEN_GRAPH_RENDER_WIDTH);
  })().catch((err) => {
    logger.warn({ err, pollId }, "OG pre-warm render failed");
  });
}
