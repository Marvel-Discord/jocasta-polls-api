import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { RenderedPng, SatoriElement } from "@/og/render";
import {
  type OgListInput,
  type OgPollInput,
  getOgHome,
  getOgList,
  getOgPoll,
  invalidateOg,
  renderOg,
} from "@/og/service";
import { FIXTURE_POLLS, type FixturePoll } from "./fixtures";

// Controllable renderElement passthrough: tests that need to pin PNG
// sizes or render timing set renderHook.fn; everything else renders for
// real through the actual implementation.
const renderHook = vi.hoisted(() => ({
  fn: null as null | ((width: number) => Promise<RenderedPng>),
}));

vi.mock("@/og/render", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/og/render")>();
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
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const PRISTINE_POLLS: FixturePoll[] = FIXTURE_POLLS.map((poll) => ({
  ...poll,
}));

beforeEach(() => {
  FIXTURE_POLLS.length = 0;
  FIXTURE_POLLS.push(...PRISTINE_POLLS.map((poll) => ({ ...poll })));
});

function pollInput(id: number): OgPollInput {
  return {
    id,
    question: `Question ${id}`,
    showQuestion: true,
    tag: { name: "movies", colour: null },
    num: null,
    totalVotes: 3,
    image: null,
    isNew: false,
  };
}

describe("getOgPoll", () => {
  it("assembles a published poll with vote totals and tag info", async () => {
    expect(await getOgPoll(1)).toEqual({
      id: 1,
      question: "P1 published visible voting",
      showQuestion: true,
      tag: { name: "T1 persistent tag", colour: null },
      num: 1,
      totalVotes: 3,
      image: null,
      isNew: false,
    });
    expect((await getOgPoll(2))?.totalVotes).toBe(2);
  });

  it("returns null for unpublished, draft, and unknown polls", async () => {
    expect(await getOgPoll(3)).toBeNull();
    expect(await getOgPoll(6)).toBeNull();
    expect(await getOgPoll(999)).toBeNull();
  });

  it("flags polls started within the last 48 hours as new", async () => {
    FIXTURE_POLLS[0].start_time = new Date(Date.now() - 3600 * 1000);
    expect((await getOgPoll(1))?.isNew).toBe(true);
  });
});

describe("getOgList", () => {
  it("assembles a search list with totals and entries", async () => {
    const list = await getOgList({ search: "P1", order: "newest" });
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
      },
    ]);
  });

  it("resolves merged search+tag lists with tag info", async () => {
    const list = await getOgList({ search: "zephyr", tag: 1, order: "newest" });
    expect(list?.mode).toBe("search");
    expect(list?.query).toBe("zephyr");
    expect(list?.tag).toEqual({ name: "T1 persistent tag", colour: null });
    expect(list?.total).toBe(1);
    expect(list?.entries.map((entry) => entry.id)).toEqual([2]);
  });

  it("maps oldest to time/asc for tag browse", async () => {
    const list = await getOgList({ tag: 1, order: "oldest" });
    expect(list?.mode).toBe("tag");
    expect(list?.query).toBeUndefined();
    expect(list?.tag).toEqual({ name: "T1 persistent tag", colour: null });
    expect(list?.total).toBe(3);
    expect(list?.entries.map((entry) => entry.id)).toEqual([5, 1, 2]);
  });

  it("maps most_votes to votes/desc", async () => {
    const list = await getOgList({ tag: 1, order: "most_votes" });
    expect(list?.entries.map((entry) => entry.id)).toEqual([1, 2, 5]);
  });

  it("maps least_votes to votes/asc", async () => {
    const list = await getOgList({ tag: 1, order: "least_votes" });
    expect(list?.entries.map((entry) => entry.id)).toEqual([5, 2, 1]);
  });

  it("falls back to a #id pill name for an unknown tag", async () => {
    const list = await getOgList({ tag: 999, order: "newest" });
    expect(list?.mode).toBe("tag");
    expect(list?.tag).toEqual({ name: "#999", colour: null });
    expect(list?.total).toBe(0);
    expect(list?.entries).toEqual([]);
  });
});

describe("getOgHome", () => {
  it("assembles the home card from the newest published polls", async () => {
    const home = await getOgHome();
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
    expect(await getOgHome()).toBeNull();
  });
});

describe("renderOg", () => {
  it("renders a poll card at the requested width with the height floor", async () => {
    const rendered = await renderOg("poll", pollInput(101), RENDER_WIDTH);
    expect(rendered.width).toBe(RENDER_WIDTH);
    expect(rendered.height).toBeGreaterThanOrEqual(POLL_MIN_HEIGHT);
    expect(rendered.png.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
  });

  it("renders list, home, and brand cards without the height floor", async () => {
    const list: OgListInput = {
      mode: "search",
      query: "zephyr",
      order: "newest",
      total: 0,
      entries: [],
    };
    const listRendered = await renderOg("search", list, RENDER_WIDTH);
    expect(listRendered.width).toBe(RENDER_WIDTH);
    expect(listRendered.height).toBeGreaterThan(0);

    const homeRendered = await renderOg(
      "home",
      { featured: pollInput(106), recent: [] },
      RENDER_WIDTH,
    );
    expect(homeRendered.width).toBe(RENDER_WIDTH);
    expect(homeRendered.height).toBeGreaterThan(0);

    const brandRendered = await renderOg("brand", null, RENDER_WIDTH);
    expect(brandRendered.width).toBe(RENDER_WIDTH);
    expect(brandRendered.height).toBeGreaterThan(0);
  });

  it("returns the identical rendered object for a repeated key", async () => {
    const first = await renderOg("poll", pollInput(102), RENDER_WIDTH);
    const second = await renderOg("poll", pollInput(102), RENDER_WIDTH);
    expect(second).toBe(first);
  });

  it("dedupes concurrent renders for the same key", async () => {
    const [a, b] = await Promise.all([
      renderOg("poll", pollInput(103), RENDER_WIDTH),
      renderOg("poll", pollInput(103), RENDER_WIDTH),
    ]);
    expect(a).toBe(b);
  });

  it("renders distinct keys independently", async () => {
    const a = await renderOg("poll", pollInput(104), RENDER_WIDTH);
    const b = await renderOg("poll", pollInput(105), RENDER_WIDTH);
    expect(b).not.toBe(a);
  });
});

describe("invalidateOg", () => {
  afterEach(() => {
    renderHook.fn = null;
  });

  it("re-renders a previously cached key after invalidation", async () => {
    const first = await renderOg("poll", pollInput(201), RENDER_WIDTH);
    const cached = await renderOg("poll", pollInput(201), RENDER_WIDTH);
    expect(cached).toBe(first);

    invalidateOg();

    const reRendered = await renderOg("poll", pollInput(201), RENDER_WIDTH);
    expect(reRendered).not.toBe(first);
  });

  it("does not join a stale in-flight render and never caches its result", async () => {
    const stale = renderOg("poll", pollInput(301), RENDER_WIDTH);
    invalidateOg();
    const fresh = await renderOg("poll", pollInput(301), RENDER_WIDTH);
    const staleResult = await stale;

    expect(fresh).not.toBe(staleResult);
    const cached = await renderOg("poll", pollInput(301), RENDER_WIDTH);
    expect(cached).toBe(fresh);
  });

  it("resets byte accounting so post-flush entries stay cached", async () => {
    renderHook.fn = async (width) => ({
      png: Buffer.allocUnsafe(70 * 1024 * 1024),
      width,
      height: 315,
      renderMs: 0,
    });
    await renderOg("poll", pollInput(401), RENDER_WIDTH);

    invalidateOg();

    renderHook.fn = async (width) => ({
      png: Buffer.alloc(1024),
      width,
      height: 315,
      renderMs: 0,
    });
    const first = await renderOg("poll", pollInput(402), RENDER_WIDTH);
    await renderOg("poll", pollInput(403), RENDER_WIDTH);
    const again = await renderOg("poll", pollInput(402), RENDER_WIDTH);

    expect(again).toBe(first);
  });
});
