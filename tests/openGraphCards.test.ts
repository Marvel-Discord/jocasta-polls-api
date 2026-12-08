import { describe, expect, it } from "vitest";
import sharp from "sharp";
import type { ArtworkSlot } from "@/opengraph/artwork";
import {
  buildBrandFallbackElement,
  buildHomeCardElement,
  buildListCardElement,
  buildPollCardElement,
  type OpenGraphHomeInput,
  type OpenGraphListEntry,
  type OpenGraphListInput,
  type OpenGraphPollInput,
} from "@/opengraph/cards";
import { renderElement, type SatoriElement } from "@/opengraph/render";

const RENDER_WIDTH = 600;
const SCALE_FACTOR = 0.5;
const POLL_MIN_HEIGHT = 315;

function occurrences(haystack: string, needle: string): number {
  return haystack.split(needle).length - 1;
}

function tree(el: SatoriElement): string {
  return JSON.stringify(el);
}

async function solidPngDataUrl(): Promise<string> {
  const buf = await sharp({
    create: { width: 60, height: 40, channels: 4, background: "#804020" },
  })
    .png()
    .toBuffer();
  return `data:image/png;base64,${buf.toString("base64")}`;
}

async function expectValidCardWebp(image: Buffer, minHeight: number) {
  expect(image.subarray(0, 4).toString("latin1")).toBe("RIFF");
  expect(image.subarray(8, 12).toString("latin1")).toBe("WEBP");
  const { data, info } = await sharp(image)
    .raw()
    .toBuffer({ resolveWithObject: true });
  expect(info.width).toBe(RENDER_WIDTH);
  expect(info.height).toBeGreaterThanOrEqual(minHeight);
  expect(info.channels).toBe(4);
  let transparent = 0;
  let opaque = 0;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] === 0) transparent++;
    else if (data[i] === 255) opaque++;
  }
  expect(transparent).toBeGreaterThan(0);
  expect(opaque).toBeGreaterThan(0);
}

function expectNoMemberOrChoiceData(serialized: string) {
  expect(serialized).not.toContain("message_id");
  expect(serialized).not.toMatch(/"children":\[\d+(,\d+)+\]/);
}

function poll(overrides: Partial<OpenGraphPollInput> = {}): OpenGraphPollInput {
  return {
    id: 42,
    question: "Who is the strongest Avenger?",
    showQuestion: true,
    tag: { name: "thor", colour: 0x3478f6 },
    num: 7,
    totalVotes: 1234,
    image: null,
    isNew: true,
    startTime: null,
    ...overrides,
  };
}

function entry(id: number, question: string, totalVotes = 42): OpenGraphListEntry {
  return {
    id,
    question,
    tag: { name: "movies", colour: null },
    totalVotes,
    startTime: null,
  };
}

function list(overrides: Partial<OpenGraphListInput> = {}): OpenGraphListInput {
  return {
    mode: "search",
    query: "loki",
    order: "newest",
    total: 12,
    entries: [
      entry(1, "Best Loki moment?"),
      entry(2, "Was Loki right?"),
      entry(3, "Loki series ranking?"),
      entry(4, "Favorite Loki actor?"),
      entry(5, "Loki helmet yes or no?"),
    ],
    ...overrides,
  };
}

function home(overrides: Partial<OpenGraphHomeInput> = {}): OpenGraphHomeInput {
  return {
    featured: poll({
      id: 7,
      question: "Rate the finale",
      totalVotes: 99,
      isNew: true,
    }),
    recent: [
      entry(8, "Second question?"),
      entry(9, "Third question?"),
      entry(10, "Fourth question?"),
      entry(11, "Fifth question?"),
      entry(12, "Sixth question?"),
    ],
    ...overrides,
  };
}

describe("OpenGraph poll card builder", () => {
  it("renders a valid WebP and embeds question and total votes once", async () => {
    const el = buildPollCardElement(poll(), SCALE_FACTOR);
    const serialized = tree(el);
    expect(occurrences(serialized, "Who is the strongest Avenger?")).toBe(1);
    expect(serialized).toContain('"1,234 votes"');
    expect(occurrences(serialized, " votes")).toBe(1);
    expectNoMemberOrChoiceData(serialized);
    const result = await renderElement(el, RENDER_WIDTH);
    await expectValidCardWebp(result.image, POLL_MIN_HEIGHT);
  });

  it("omits the question text when showQuestion is false", async () => {
    const el = buildPollCardElement(poll({ showQuestion: false }), SCALE_FACTOR);
    expect(occurrences(tree(el), "Who is the strongest Avenger?")).toBe(0);
    const result = await renderElement(el, RENDER_WIDTH);
    await expectValidCardWebp(result.image, POLL_MIN_HEIGHT);
  });

  it("shows the NEW pill leftmost iff isNew", () => {
    const withNew = tree(buildPollCardElement(poll({ isNew: true }), SCALE_FACTOR));
    expect(withNew).toContain('"NEW"');
    expect(withNew).not.toContain("boxShadow");
    expect(withNew.indexOf('"NEW"')).toBeLessThan(withNew.indexOf('"thor"'));
    const withoutNew = tree(buildPollCardElement(poll({ isNew: false }), SCALE_FACTOR));
    expect(withoutNew).not.toContain('"NEW"');
    expect(withoutNew).not.toContain("rgba(234,35,40,0.85)");
  });

  it("strips mentions and markdown characters from the question", () => {
    const el = buildPollCardElement(
      poll({ question: "Ping <@123456789012345678> and **rate** _Endgame_" }),
      SCALE_FACTOR,
    );
    const serialized = tree(el);
    expect(serialized).toContain("Ping @user and rate Endgame");
    expect(serialized).not.toContain("123456789012345678");
    expect(serialized).not.toContain("**");
  });

  it("truncates the question at the minimal-card cap", () => {
    const serialized = tree(
      buildPollCardElement(poll({ question: "a".repeat(200) }), SCALE_FACTOR),
    );
    expect(serialized).toContain(`${"a".repeat(149)}…`);
    expect(serialized).not.toContain("a".repeat(150));
  });

  it("carries the shell outline and header metrics", () => {
    const serialized = tree(buildPollCardElement(poll(), SCALE_FACTOR));
    expect(serialized).toContain('"border":"3px solid #161618"');
    expect(serialized).toContain('"background":"#2b2c2f"');
    expect(serialized).toContain('"borderRadius":31.5');
    expect(serialized).toContain('"padding":12');
    expect(serialized).not.toContain("boxShadow");
    expect(serialized).toContain('"fontSize":21');
    expect(serialized).toContain('"fontWeight":600');
    expect(serialized).toContain('"color":"#b2b4bd"');
    expect(serialized).toContain('"fontSize":6.5');
    expect(serialized).toContain("polls.marvelcord.com");
  });

  it("embeds the artwork slot box and centers portrait artwork", async () => {
    const src = await solidPngDataUrl();
    const landscape: ArtworkSlot = {
      width: 540,
      height: 360,
      src,
      naturalAspect: 1.5,
    };
    const el = buildPollCardElement(poll(), SCALE_FACTOR, landscape);
    const serialized = tree(el);
    expect(serialized).toContain(`"src":"${src}"`);
    expect(serialized).toContain('"width":540');
    expect(serialized).toContain('"height":360');
    expect(serialized).toContain('"objectFit":"cover"');
    expect(serialized).toContain('"alignSelf":"center"');
    expect(serialized).toContain('"marginTop":7');
    const portrait: ArtworkSlot = {
      width: 223,
      height: 310,
      src,
      naturalAspect: 223 / 310,
    };
    const portraitTree = tree(buildPollCardElement(poll(), SCALE_FACTOR, portrait));
    expect(portraitTree).toContain('"width":223');
    expect(portraitTree).toContain('"height":310');
    expect(portraitTree).toContain('"alignSelf":"center"');
    const result = await renderElement(el, RENDER_WIDTH);
    await expectValidCardWebp(result.image, POLL_MIN_HEIGHT);
  });

  it("renders without artwork when the slot is null", async () => {
    const nullSlot: ArtworkSlot = {
      width: 0,
      height: 0,
      src: null,
      naturalAspect: null,
    };
    expect(tree(buildPollCardElement(poll(), SCALE_FACTOR, nullSlot))).not.toContain(
      "objectFit",
    );
    expect(tree(buildPollCardElement(poll(), SCALE_FACTOR))).not.toContain("objectFit");
    const result = await renderElement(buildPollCardElement(poll(), SCALE_FACTOR), RENDER_WIDTH);
    await expectValidCardWebp(result.image, POLL_MIN_HEIGHT);
  });

  it("falls back to the red poll pill when the tag is null", () => {
    const serialized = tree(buildPollCardElement(poll({ tag: null }), SCALE_FACTOR));
    expect(serialized).toContain('["poll"]');
    expect(serialized).toContain('"background":"#ea2328"');
  });

  it("picks the pill foreground by tag colour contrast", () => {
    const light = tree(
      buildPollCardElement(
        poll({ tag: { name: "bright", colour: 0xffffff } }),
        SCALE_FACTOR,
      ),
    );
    expect(light).toContain('"color":"#000000"');
    const dark = tree(
      buildPollCardElement(
        poll({ tag: { name: "dark", colour: 0x001133 } }),
        SCALE_FACTOR,
      ),
    );
    expect(dark).toContain('"color":"#ffffff"');
  });
});

describe("OpenGraph list card builder", () => {
  it("renders query title, meta line, rows with pills and votes", async () => {
    const el = buildListCardElement(list(), SCALE_FACTOR);
    const serialized = tree(el);
    expect(occurrences(serialized, "“loki”")).toBe(1);
    expect(serialized).toContain("12 polls · newest first");
    expect(occurrences(serialized, '"movies"')).toBe(5);
    expect(occurrences(serialized, " votes")).toBe(5);
    expectNoMemberOrChoiceData(serialized);
    expect(serialized).toContain('"fontSize":18');
    expect(serialized).toContain('"fontSize":13');
    expect(serialized).toContain('"border":"3px solid #161618"');
    expect(serialized).toContain('"background":"#37383d"');
    expect(serialized).toContain('"marginTop":4');
    expect(serialized).toContain('"marginBottom":4');
    const result = await renderElement(el, RENDER_WIDTH, { minHeight: 0 });
    await expectValidCardWebp(result.image, 0);
  });

  it("truncates search rows at the 64-char cap", () => {
    const serialized = tree(
      buildListCardElement(list({ entries: [entry(1, "b".repeat(100))] }), SCALE_FACTOR),
    );
    expect(serialized).toContain(`${"b".repeat(63)}…`);
    expect(serialized).not.toContain("b".repeat(64));
  });

  it("truncates the quoted query title at the 60-char cap", () => {
    const serialized = tree(
      buildListCardElement(list({ query: "q".repeat(100) }), SCALE_FACTOR),
    );
    expect(serialized).toContain(`“${"q".repeat(59)}…`);
    expect(serialized).not.toContain("q".repeat(60));
  });

  it("merged search+tag carries the quoted query and a single big pill", async () => {
    const el = buildListCardElement(
      list({ tag: { name: "villains", colour: 0x8b0000 } }),
      SCALE_FACTOR,
    );
    const serialized = tree(el);
    expect(occurrences(serialized, "“loki”")).toBe(1);
    expect(occurrences(serialized, '"villains"')).toBe(1);
    expect(occurrences(serialized, '"movies"')).toBe(0);
    expect(occurrences(serialized, " votes")).toBe(5);
    expect(serialized).toContain('"fontSize":15');
    expect(serialized).toContain('"background":"#8b0000"');
    const result = await renderElement(el, RENDER_WIDTH, { minHeight: 0 });
    await expectValidCardWebp(result.image, 0);
  });

  it("merged rows truncate at the 80-char cap", () => {
    const serialized = tree(
      buildListCardElement(
        list({
          tag: { name: "villains", colour: 0x8b0000 },
          entries: [entry(1, "c".repeat(120))],
        }),
        SCALE_FACTOR,
      ),
    );
    expect(serialized).toContain(`${"c".repeat(79)}…`);
    expect(serialized).not.toContain("c".repeat(80));
  });

  it("tag mode renders the big tag pill without a query node", async () => {
    const el = buildListCardElement(
      list({
        mode: "tag",
        tag: { name: "comics", colour: 0x00ff88 },
        order: "most_votes",
        total: 1,
        entries: [entry(1, "Best run?")],
      }),
      SCALE_FACTOR,
    );
    const serialized = tree(el);
    expect(occurrences(serialized, '"comics"')).toBe(1);
    expect(serialized).not.toContain("“");
    expect(serialized).toContain("1 poll · most votes first");
    expect(occurrences(serialized, '"42 votes"')).toBe(1);
    expect(occurrences(serialized, '"movies"')).toBe(0);
    expect(serialized).toContain('"alignSelf":"flex-start"');
    const result = await renderElement(el, RENDER_WIDTH, { minHeight: 0 });
    await expectValidCardWebp(result.image, 0);
  });

  it("renders the no-polls-found state without a divider", async () => {
    const el = buildListCardElement(list({ entries: [], total: 0 }), SCALE_FACTOR);
    const serialized = tree(el);
    expect(serialized).toContain("No polls found");
    expect(serialized).toContain("0 polls · newest first");
    expect(serialized).not.toContain('"background":"#37383d"');
    const result = await renderElement(el, RENDER_WIDTH, { minHeight: 0 });
    await expectValidCardWebp(result.image, 0);
  });

  it("drops entries beyond five", () => {
    const serialized = tree(
      buildListCardElement(
        list({
          entries: [
            entry(1, "one?"),
            entry(2, "two?"),
            entry(3, "three?"),
            entry(4, "four?"),
            entry(5, "five?"),
            entry(6, "six?"),
          ],
        }),
        SCALE_FACTOR,
      ),
    );
    expect(serialized).toContain("five?");
    expect(serialized).not.toContain("six?");
  });
});

describe("OpenGraph home card builder", () => {
  it("renders wordmark, labels, featured row and numbered recent rows", async () => {
    const el = buildHomeCardElement(home(), SCALE_FACTOR);
    const serialized = tree(el);
    expect(occurrences(serialized, "Marvel Discord Polls")).toBe(1);
    expect(serialized).toContain('"fontFamily":"Mona Sans Expanded"');
    expect(serialized).toContain('"fontSize":18');
    expect(serialized).toContain('"fontWeight":700');
    expect(serialized).toContain("LATEST POLL");
    expect(serialized).toContain("RECENT POLLS");
    expect(serialized).toContain('"fontSize":7.5');
    expect(serialized).toContain('"letterSpacing":"1px"');
    expect(occurrences(serialized, "Rate the finale")).toBe(1);
    expect(serialized).toContain('"fontSize":14');
    expect(occurrences(serialized, " votes")).toBe(6);
    for (const label of ["2.", "3.", "4.", "5.", "6."]) {
      expect(serialized).toContain(`"${label}"`);
    }
    expect(serialized).toContain('"background":"#37383d"');
    expect(serialized).toContain('"marginTop":8');
    expect(serialized).toContain('"marginBottom":8');
    expectNoMemberOrChoiceData(serialized);
    const result = await renderElement(el, RENDER_WIDTH, { minHeight: 0 });
    await expectValidCardWebp(result.image, 0);
  });

  it("never shows the NEW pill even when the featured poll is new", () => {
    const serialized = tree(buildHomeCardElement(home(), SCALE_FACTOR));
    expect(serialized).not.toContain('"NEW"');
    expect(serialized).not.toContain("rgba(234,35,40,0.85)");
  });

  it("omits the featured question text when showQuestion is false", () => {
    const serialized = tree(
      buildHomeCardElement(
        { ...home(), featured: poll({ showQuestion: false, totalVotes: 99 }) },
        SCALE_FACTOR,
      ),
    );
    expect(occurrences(serialized, "Who is the strongest Avenger?")).toBe(0);
    expect(serialized).toContain('"99 votes"');
  });

  it("embeds the featured artwork slot without a top margin", async () => {
    const src = await solidPngDataUrl();
    const art: ArtworkSlot = {
      width: 540,
      height: 270,
      src,
      naturalAspect: 2,
    };
    const el = buildHomeCardElement(home(), SCALE_FACTOR, art);
    const serialized = tree(el);
    expect(serialized).toContain(`"src":"${src}"`);
    expect(serialized).toContain('"width":540');
    expect(serialized).toContain('"height":270');
    expect(serialized).toContain('"alignSelf":"center"');
    expect(serialized).not.toContain('"marginTop":7');
    const result = await renderElement(el, RENDER_WIDTH, { minHeight: 0 });
    await expectValidCardWebp(result.image, 0);
  });

  it("truncates the featured question at the home cap", () => {
    const serialized = tree(
      buildHomeCardElement(
        {
          ...home(),
          featured: poll({ question: "d".repeat(120), totalVotes: 99 }),
        },
        SCALE_FACTOR,
      ),
    );
    expect(serialized).toContain(`${"d".repeat(74)}…`);
    expect(serialized).not.toContain("d".repeat(75));
  });

  it("caps the recent list at five entries", () => {
    const serialized = tree(
      buildHomeCardElement(
        {
          ...home(),
          recent: [
            entry(8, "r8?"),
            entry(9, "r9?"),
            entry(10, "r10?"),
            entry(11, "r11?"),
            entry(12, "r12?"),
            entry(13, "r13?"),
          ],
        },
        SCALE_FACTOR,
      ),
    );
    expect(serialized).toContain("r12?");
    expect(serialized).not.toContain("r13?");
  });
});

describe("OpenGraph brand fallback builder", () => {
  it("renders wordmark and tagline only", async () => {
    const el = buildBrandFallbackElement(SCALE_FACTOR);
    const serialized = tree(el);
    expect(occurrences(serialized, "Marvel Discord Polls")).toBe(1);
    expect(serialized).toContain(
      "Vote on Marvel polls — created by the Marvel Discord",
    );
    expect(occurrences(serialized, " votes")).toBe(0);
    expect(serialized).not.toContain("LATEST POLL");
    expect(serialized).not.toContain("RECENT POLLS");
    expect(serialized).toContain('"border":"3px solid #161618"');
    const result = await renderElement(el, RENDER_WIDTH, { minHeight: 0 });
    await expectValidCardWebp(result.image, 0);
  });
});
