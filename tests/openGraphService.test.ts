import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RenderedImage, SatoriElement } from "@/opengraph/render";
import {
  type OpenGraphHomeInput,
  type OpenGraphListInput,
  type OpenGraphPollInput,
  getOpenGraphHome,
  getOpenGraphList,
  getOpenGraphPoll,
  openGraphCacheTtlSeconds,
  OPEN_GRAPH_RENDER_WIDTH,
  renderOpenGraph,
  warmOpenGraph,
} from "@/opengraph/service";
import { invalidateOpenGraphCache } from "@/opengraph/renderCache";
import { FIXTURE_POLLS, type FixturePoll } from "./fixtures";

// Controllable renderElement passthrough: tests that need to pin rendered
// image sizes or render timing set renderHook.fn; everything else renders for
// real through the actual implementation.
const renderHook = vi.hoisted(() => ({
  fn: null as null | ((width: number) => Promise<RenderedImage>),
}));

vi.mock("@/opengraph/render", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/opengraph/render")>();
  return {
    ...actual,
    renderElement: (
      el: SatoriElement,
      width: number,
      opts?: { minHeight?: number },
    ) =>
      renderHook.fn !== null
        ? renderHook.fn(width)
        : actual.renderElement(el, width, opts),
  };
});

const RENDER_WIDTH = 600;
const POLL_MIN_HEIGHT = 315;
function expectWebpHeader(image: Buffer): void {
  expect(image.subarray(0, 4).toString("latin1")).toBe("RIFF");
  expect(image.subarray(8, 12).toString("latin1")).toBe("WEBP");
}

const PRISTINE_POLLS: FixturePoll[] = FIXTURE_POLLS.map((poll) => ({
  ...poll,
}));

beforeEach(() => {
  FIXTURE_POLLS.length = 0;
  FIXTURE_POLLS.push(...PRISTINE_POLLS.map((poll) => ({ ...poll })));
});

function pollInput(id: number): OpenGraphPollInput {
  return {
    id,
    question: `Question ${id}`,
    showQuestion: true,
    tag: { name: "movies", colour: null },
    num: null,
    totalVotes: 3,
    image: null,
    isNew: false,
    startTime: null,
  };
}

describe("getOpenGraphPoll", () => {
  it("assembles a published poll with vote totals and tag info", async () => {
    expect(await getOpenGraphPoll(1)).toEqual({
      id: 1,
      question: "P1 published visible voting",
      showQuestion: true,
      tag: { name: "T1 persistent tag", colour: null },
      num: 1,
      totalVotes: 3,
      image: null,
      isNew: false,
      startTime: PRISTINE_POLLS[0].start_time,
    });
    expect((await getOpenGraphPoll(2))?.totalVotes).toBe(2);
  });

  it("returns null for unpublished, draft, and unknown polls", async () => {
    expect(await getOpenGraphPoll(3)).toBeNull();
    expect(await getOpenGraphPoll(6)).toBeNull();
    expect(await getOpenGraphPoll(999)).toBeNull();
  });

  it("flags polls started within the last 48 hours as new", async () => {
    FIXTURE_POLLS[0].start_time = new Date(Date.now() - 3600 * 1000);
    expect((await getOpenGraphPoll(1))?.isNew).toBe(true);
  });
});

describe("getOpenGraphList", () => {
  it("assembles a search list with totals and entries", async () => {
    const list = await getOpenGraphList({ search: "P1", order: "newest" });
    expect(list?.mode).toBe("search");
    expect(list?.query).toBe("P1");
    expect(list?.tag).toBeUndefined();
    expect(list?.order).toBe("newest");
    expect(list?.total).toBe(1);
    expect(list?.entries).toEqual([
      {
        id: 1,
        question: "P1 published visible voting",
        tag: { name: "T1 persistent tag", colour: null },
        totalVotes: 3,
        startTime: PRISTINE_POLLS[0].start_time,
      },
    ]);
  });

  it("resolves merged search+tag lists with tag info", async () => {
    const list = await getOpenGraphList({ search: "zephyr", tag: 1, order: "newest" });
    expect(list?.mode).toBe("search");
    expect(list?.query).toBe("zephyr");
    expect(list?.tag).toEqual({ name: "T1 persistent tag", colour: null });
    expect(list?.total).toBe(1);
    expect(list?.entries.map((entry) => entry.id)).toEqual([2]);
  });

  it("maps oldest to time/asc for tag browse", async () => {
    const list = await getOpenGraphList({ tag: 1, order: "oldest" });
    expect(list?.mode).toBe("tag");
    expect(list?.query).toBeUndefined();
    expect(list?.tag).toEqual({ name: "T1 persistent tag", colour: null });
    expect(list?.total).toBe(3);
    expect(list?.entries.map((entry) => entry.id)).toEqual([5, 1, 2]);
  });

  it("maps most_votes to votes/desc", async () => {
    const list = await getOpenGraphList({ tag: 1, order: "most_votes" });
    expect(list?.entries.map((entry) => entry.id)).toEqual([1, 2, 5]);
  });

  it("maps least_votes to votes/asc", async () => {
    const list = await getOpenGraphList({ tag: 1, order: "least_votes" });
    expect(list?.entries.map((entry) => entry.id)).toEqual([5, 2, 1]);
  });

  it("falls back to a #id pill name for an unknown tag", async () => {
    const list = await getOpenGraphList({ tag: 999, order: "newest" });
    expect(list?.mode).toBe("tag");
    expect(list?.tag).toEqual({ name: "#999", colour: null });
    expect(list?.total).toBe(0);
    expect(list?.entries).toEqual([]);
  });
});

describe("getOpenGraphHome", () => {
  it("assembles the home card from the newest published polls", async () => {
    const home = await getOpenGraphHome();
    expect(home?.featured.id).toBe(4);
    expect(home?.featured.totalVotes).toBe(1);
    expect(home?.featured.tag).toEqual({
      name: "T2 non-persistent tag",
      colour: null,
    });
    expect(home?.recent.map((entry) => entry.id)).toEqual([2, 1, 5]);
  });

  it("returns null when no polls are published", async () => {
    FIXTURE_POLLS.length = 0;
    expect(await getOpenGraphHome()).toBeNull();
  });
});

describe("renderOpenGraph", () => {
  it("renders a poll card at the requested width with the height floor", async () => {
    const rendered = await renderOpenGraph("poll", pollInput(101), RENDER_WIDTH);
    expect(rendered.width).toBe(RENDER_WIDTH);
    expect(rendered.height).toBeGreaterThanOrEqual(POLL_MIN_HEIGHT);
    expectWebpHeader(rendered.image);
  });

  it("renders list, home, and brand cards without the height floor", async () => {
    const list: OpenGraphListInput = {
      mode: "search",
      query: "zephyr",
      order: "newest",
      total: 0,
      entries: [],
    };
    const listRendered = await renderOpenGraph("search", list, RENDER_WIDTH);
    expect(listRendered.width).toBe(RENDER_WIDTH);
    expect(listRendered.height).toBeGreaterThan(0);

    const homeRendered = await renderOpenGraph(
      "home",
      { featured: pollInput(106), recent: [] },
      RENDER_WIDTH,
    );
    expect(homeRendered.width).toBe(RENDER_WIDTH);
    expect(homeRendered.height).toBeGreaterThan(0);

    const brandRendered = await renderOpenGraph("brand", null, RENDER_WIDTH);
    expect(brandRendered.width).toBe(RENDER_WIDTH);
    expect(brandRendered.height).toBeGreaterThan(0);
  });

  it("returns the identical rendered image for a repeated key", async () => {
    const first = await renderOpenGraph("poll", pollInput(102), RENDER_WIDTH);
    const second = await renderOpenGraph("poll", pollInput(102), RENDER_WIDTH);
    expect(second.image).toBe(first.image);
  });

  it("dedupes concurrent renders for the same key", async () => {
    const [a, b] = await Promise.all([
      renderOpenGraph("poll", pollInput(103), RENDER_WIDTH),
      renderOpenGraph("poll", pollInput(103), RENDER_WIDTH),
    ]);
    expect(a.image).toBe(b.image);
  });

  it("renders distinct keys independently", async () => {
    const a = await renderOpenGraph("poll", pollInput(104), RENDER_WIDTH);
    const b = await renderOpenGraph("poll", pollInput(105), RENDER_WIDTH);
    expect(b.image).not.toBe(a.image);
  });
});

describe("openGraphCacheTtlSeconds", () => {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;
  const NOW = new Date("2026-12-06T12:00:00.000Z");

  function ago(ms: number): Date {
    return new Date(NOW.getTime() - ms);
  }

  it("maps ages below two hours to the 5-minute tier", () => {
    expect(openGraphCacheTtlSeconds([ago(0)], undefined, NOW)).toBe(300);
    expect(openGraphCacheTtlSeconds([ago(2 * HOUR - 1000)], undefined, NOW)).toBe(300);
  });

  it("treats exactly two hours as the 15-minute tier", () => {
    expect(openGraphCacheTtlSeconds([ago(2 * HOUR)], undefined, NOW)).toBe(900);
  });

  it("treats exactly 24 hours as the 2-hour tier", () => {
    expect(openGraphCacheTtlSeconds([ago(DAY)], undefined, NOW)).toBe(7200);
  });

  it("treats exactly seven days as the 24-hour tier", () => {
    expect(openGraphCacheTtlSeconds([ago(7 * DAY)], undefined, NOW)).toBe(86400);
  });

  it("maps negative ages to the 5-minute tier", () => {
    expect(
      openGraphCacheTtlSeconds([new Date(NOW.getTime() + HOUR)], undefined, NOW),
    ).toBe(300);
  });

  it("returns 86400 for no polls or all-null start times", () => {
    expect(openGraphCacheTtlSeconds([], undefined, NOW)).toBe(86400);
    expect(openGraphCacheTtlSeconds([null, null], undefined, NOW)).toBe(86400);
  });

  it("skips null start times when picking the minimum age", () => {
    expect(openGraphCacheTtlSeconds([null, ago(30 * DAY)], undefined, NOW)).toBe(
      86400,
    );
  });

  it("uses the minimum age across polls", () => {
    expect(
      openGraphCacheTtlSeconds([ago(30 * DAY), ago(30 * MIN)], undefined, NOW),
    ).toBe(300);
    expect(
      openGraphCacheTtlSeconds([ago(30 * DAY), ago(3 * HOUR)], undefined, NOW),
    ).toBe(900);
  });

  it("caps the tier via min without raising it", () => {
    expect(openGraphCacheTtlSeconds([ago(30 * DAY)], 43200, NOW)).toBe(43200);
    expect(openGraphCacheTtlSeconds([ago(30 * MIN)], 43200, NOW)).toBe(300);
    expect(openGraphCacheTtlSeconds([ago(30 * HOUR)], 43200, NOW)).toBe(7200);
  });
});

describe("renderOpenGraph cache TTL selection", () => {
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  beforeEach(() => {
    renderHook.fn = async (width) => ({
      image: Buffer.alloc(8),
      width,
      height: 100,
      renderMs: 0,
    });
  });

  afterEach(() => {
    renderHook.fn = null;
  });

  it("tiers a poll card by the poll's own start time", async () => {
    const cases: Array<[number, number]> = [
      [30 * MIN, 300],
      [3 * HOUR, 900],
      [30 * HOUR, 7200],
      [30 * DAY, 86400],
    ];
    for (const [ageMs, ttl] of cases) {
      const input = {
        ...pollInput(601),
        startTime: new Date(Date.now() - ageMs),
      };
      const rendered = await renderOpenGraph("poll", input, RENDER_WIDTH);
      expect(rendered.cacheTtlSeconds).toBe(ttl);
    }
  });

  it("recomputes the tier on cache hits as the poll ages", async () => {
    const freshInput = {
      ...pollInput(602),
      startTime: new Date(Date.now() - 30 * MIN),
    };
    const fresh = await renderOpenGraph("poll", freshInput, RENDER_WIDTH);
    expect(fresh.cacheTtlSeconds).toBe(300);
    const agedInput = {
      ...pollInput(602),
      startTime: new Date(Date.now() - 30 * DAY),
    };
    const aged = await renderOpenGraph("poll", agedInput, RENDER_WIDTH);
    expect(aged.cacheTtlSeconds).toBe(86400);
    expect(aged.image).toBe(fresh.image);
  });

  it("tiers list cards by the minimum age across entries", async () => {
    const list: OpenGraphListInput = {
      mode: "search",
      query: "loki",
      order: "newest",
      total: 2,
      entries: [
        {
          id: 611,
          question: "old?",
          tag: null,
          totalVotes: 1,
          startTime: new Date(Date.now() - 30 * DAY),
        },
        {
          id: 612,
          question: "young?",
          tag: null,
          totalVotes: 2,
          startTime: new Date(Date.now() - 30 * MIN),
        },
      ],
    };
    const rendered = await renderOpenGraph("search", list, RENDER_WIDTH);
    expect(rendered.cacheTtlSeconds).toBe(300);
  });

  it("returns 86400 for a list with no entries", async () => {
    const list: OpenGraphListInput = {
      mode: "tag",
      order: "newest",
      total: 0,
      entries: [],
    };
    const rendered = await renderOpenGraph("tag", list, RENDER_WIDTH);
    expect(rendered.cacheTtlSeconds).toBe(86400);
  });

  it("caps the home card at 43200 when every poll is old", async () => {
    const home: OpenGraphHomeInput = {
      featured: {
        ...pollInput(621),
        startTime: new Date(Date.now() - 30 * DAY),
      },
      recent: [
        {
          id: 622,
          question: "r?",
          tag: null,
          totalVotes: 1,
          startTime: new Date(Date.now() - 60 * DAY),
        },
      ],
    };
    const rendered = await renderOpenGraph("home", home, RENDER_WIDTH);
    expect(rendered.cacheTtlSeconds).toBe(43200);
  });

  it("uses the minimum age for the home card when a poll is fresh", async () => {
    const home: OpenGraphHomeInput = {
      featured: {
        ...pollInput(623),
        startTime: new Date(Date.now() - 30 * DAY),
      },
      recent: [
        {
          id: 624,
          question: "r?",
          tag: null,
          totalVotes: 1,
          startTime: new Date(Date.now() - 30 * MIN),
        },
      ],
    };
    const rendered = await renderOpenGraph("home", home, RENDER_WIDTH);
    expect(rendered.cacheTtlSeconds).toBe(300);
  });

  it("returns 86400 for the brand fallback", async () => {
    const rendered = await renderOpenGraph("brand", null, RENDER_WIDTH);
    expect(rendered.cacheTtlSeconds).toBe(86400);
  });
});

describe("invalidateOpenGraphCache", () => {
  afterEach(() => {
    renderHook.fn = null;
  });

  it("re-renders a previously cached key after invalidation", async () => {
    const first = await renderOpenGraph("poll", pollInput(201), RENDER_WIDTH);
    const cached = await renderOpenGraph("poll", pollInput(201), RENDER_WIDTH);
    expect(cached.image).toBe(first.image);

    invalidateOpenGraphCache();

    const reRendered = await renderOpenGraph("poll", pollInput(201), RENDER_WIDTH);
    expect(reRendered.image).not.toBe(first.image);
  });

  it("does not join a stale in-flight render and never caches its result", async () => {
    const stale = renderOpenGraph("poll", pollInput(301), RENDER_WIDTH);
    invalidateOpenGraphCache();
    const fresh = await renderOpenGraph("poll", pollInput(301), RENDER_WIDTH);
    const staleResult = await stale;

    expect(fresh.image).not.toBe(staleResult.image);
    const cached = await renderOpenGraph("poll", pollInput(301), RENDER_WIDTH);
    expect(cached.image).toBe(fresh.image);
  });

  it("resets byte accounting so post-flush entries stay cached", async () => {
    renderHook.fn = async (width) => ({
      image: Buffer.allocUnsafe(70 * 1024 * 1024),
      width,
      height: 315,
      renderMs: 0,
    });
    await renderOpenGraph("poll", pollInput(401), RENDER_WIDTH);

    invalidateOpenGraphCache();

    renderHook.fn = async (width) => ({
      image: Buffer.alloc(1024),
      width,
      height: 315,
      renderMs: 0,
    });
    const first = await renderOpenGraph("poll", pollInput(402), RENDER_WIDTH);
    await renderOpenGraph("poll", pollInput(403), RENDER_WIDTH);
    const again = await renderOpenGraph("poll", pollInput(402), RENDER_WIDTH);

    expect(again.image).toBe(first.image);
  });
});

describe("warmOpenGraph", () => {
  afterEach(() => {
    renderHook.fn = null;
    invalidateOpenGraphCache();
  });

  it("pre-renders the poll card and home graphic at the served width", async () => {
    const widths: number[] = [];
    renderHook.fn = async (width) => {
      widths.push(width);
      return { image: Buffer.alloc(8), width, height: 315, renderMs: 1 };
    };

    warmOpenGraph(1); // fixture poll 1 is published
    await vi.waitFor(() =>
      expect(widths).toEqual([OPEN_GRAPH_RENDER_WIDTH, OPEN_GRAPH_RENDER_WIDTH]),
    );
  });

  it("swallows render errors instead of throwing into the write path", async () => {
    renderHook.fn = async () => {
      throw new Error("render boom");
    };

    expect(() => warmOpenGraph(1)).not.toThrow();
    // Let the background chain settle: if warmOpenGraph leaked the rejection,
    // vitest would fail the run with an unhandled error.
    await new Promise((resolve) => setTimeout(resolve, 25));
  });
});
