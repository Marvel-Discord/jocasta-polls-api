import type { ArtworkSlot } from "@/og/artwork";
import { getLogoSrc } from "@/og/logo";
import { BASE_WIDTH, type SatoriElement } from "@/og/render";

export interface OgPollInput {
  id: number;
  question: string;
  showQuestion: boolean;
  tag: { name: string; colour: number | null } | null;
  num: number | null;
  totalVotes: number;
  image: string | null;
  isNew: boolean;
  startTime: Date | null;
}

export interface OgListEntry {
  id: number;
  question: string;
  tag: { name: string; colour: number | null } | null;
  totalVotes: number;
  startTime: Date | null;
}

export interface OgListInput {
  mode: "search" | "tag";
  query?: string;
  tag?: { name: string; colour: number | null };
  order: "newest" | "oldest" | "most_votes" | "least_votes";
  total: number;
  entries: OgListEntry[];
}

export interface OgHomeInput {
  featured: OgPollInput;
  recent: OgListEntry[];
}

type OgTag = { name: string; colour: number | null } | null | undefined;

const CARD_BG = "#2b2c2f";
const BODY = "#eeeef0";
const META = "#b2b4bd";
const RED = "#ea2328";
const SEP = "#37383d";
const BRAND_TEXT = "polls.marvelcord.com";
const OUTLINE_WIDTH = 6;
// CARD_BG composited with 50% opacity black
const OUTLINE_COLOR = "#161618";
// Must comfortably exceed Discord's mobile media corner clip so the clip lands
// inside our transparent corner cutouts (63 base = 105px at the 2000px render).
const CARD_RADIUS = 63;
const CARD_PAD = 24;
const POLL_Q_CAP = 150;
const SEARCH_TITLE_CAP = 60;
const SEARCH_Q_CAP = 64;
const TAG_Q_CAP = 80;
const HOME_Q_CAP = 75;
const HOME_TAGLINE = "Vote on Marvel polls — created by the Marvel Discord";
const ORDER_LABELS: Record<OgListInput["order"], string> = {
  newest: "newest first",
  oldest: "oldest first",
  most_votes: "most votes first",
  least_votes: "least votes first",
};

export function cardContentWidth(width: number): number {
  return width - 2 * (OUTLINE_WIDTH + CARD_PAD) * (width / BASE_WIDTH);
}

// Each mark is recoloured to the exact constant of the text it renders next
// to (META beside BRAND_TEXT, BODY beside the home header wordmark), so the
// logo colour can never drift from the neighbouring text.
const brandLogoSrc = await getLogoSrc(META).catch(() => null);
const homeLogoSrc = await getLogoSrc(BODY).catch(() => null);

function truncate(s: string, max: number): string {
  const t = String(s ?? "");
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).replace(/\s+$/, "")}…`;
}

function stripMarkdown(s: string): string {
  return String(s ?? "").replace(/[*_#`]/g, "");
}

function stripMentions(s: string): string {
  return String(s ?? "").replace(/<@!?(\d+)>/g, "@user");
}

function normWs(s: string): string {
  return String(s ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanQuestion(s: string, cap: number): string {
  return truncate(stripMarkdown(stripMentions(normWs(s))), cap);
}

function hexFromInt(n: number): string {
  return `#${Number(n).toString(16).padStart(6, "0")}`;
}

function contrastFg(hex: string): string {
  const r = Number.parseInt(hex.slice(1, 3), 16);
  const g = Number.parseInt(hex.slice(3, 5), 16);
  const b = Number.parseInt(hex.slice(5, 7), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 128 ? "#000000" : "#ffffff";
}

function tagInfo(tag: OgTag): { name: string; hex: string } {
  return {
    name: tag?.name || "poll",
    hex: tag != null && tag.colour != null ? hexFromInt(tag.colour) : RED,
  };
}

function box(
  style: Record<string, unknown>,
  children?: SatoriElement[],
): SatoriElement {
  return children
    ? { type: "div", props: { style, children } }
    : { type: "div", props: { style } };
}

function txt(text: string, style: Record<string, unknown>): SatoriElement {
  return {
    type: "div",
    props: { style: { display: "flex", ...style }, children: [text] },
  };
}

function img(src: string, style: Record<string, unknown>): SatoriElement {
  return { type: "img", props: { src, style } };
}

function votesLine(totalVotes: number): string {
  return `${totalVotes.toLocaleString("en-US")} votes`;
}

function pill(
  text: string,
  bg: string,
  fg: string,
  f: number,
  opts?: { flexShrink?: boolean },
): SatoriElement {
  const style: Record<string, unknown> = {
    display: "flex",
    background: bg,
    color: fg,
    fontSize: 13 * f,
    fontWeight: 600,
    lineHeight: 1.2,
    paddingTop: 5 * f,
    paddingBottom: 5 * f,
    paddingLeft: 8 * f,
    paddingRight: 8 * f,
    borderRadius: 9999,
    letterSpacing: `${0.3 * f}px`,
  };
  if (opts?.flexShrink) style.flexShrink = 0;
  return { type: "div", props: { style, children: [text] } };
}

function bigPill(
  name: string,
  hex: string,
  f: number,
  alignSelf?: string,
): SatoriElement {
  return {
    type: "div",
    props: {
      style: {
        display: "flex",
        ...(alignSelf ? { alignSelf } : {}),
        background: hex,
        color: contrastFg(hex),
        fontSize: 30 * f,
        fontWeight: 600,
        lineHeight: 1.2,
        paddingTop: 8 * f,
        paddingBottom: 8 * f,
        paddingLeft: 20 * f,
        paddingRight: 20 * f,
        borderRadius: 9999,
        flexShrink: 0,
      },
      children: [name],
    },
  };
}

function brandGroup(f: number): SatoriElement {
  const children: SatoriElement[] = [
    txt(BRAND_TEXT, {
      color: META,
      fontSize: 13 * f,
      fontWeight: 400,
      lineHeight: 1.2,
    }),
  ];
  if (brandLogoSrc) {
    children.push(
      img(brandLogoSrc, {
        width: 24 * f,
        height: 24 * f,
        marginTop: 3 * f,
        marginBottom: 3 * f,
      }),
    );
  }
  return box(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * f,
      flexShrink: 0,
    },
    children,
  );
}

function entryRow(
  e: OgListEntry,
  index: number,
  f: number,
  opts: { qCap: number; withTag: boolean },
): SatoriElement {
  const info = tagInfo(e.tag);
  const question = cleanQuestion(e.question, opts.qCap);
  const kids: SatoriElement[] = [
    txt(`${index + 1}.`, {
      width: 44 * f,
      flexShrink: 0,
      color: META,
      opacity: 0.5,
      fontSize: 22 * f,
      fontWeight: 800,
      lineHeight: 1.2,
    }),
    txt(question, {
      color: BODY,
      fontSize: 26 * f,
      fontWeight: 600,
      lineHeight: 1.2,
      whiteSpace: "nowrap",
      overflow: "hidden",
      flexShrink: 1,
    }),
    box({ display: "flex", flexGrow: 1, flexShrink: 1 }),
  ];
  if (opts.withTag) {
    kids.push({
      type: "div",
      props: {
        style: {
          display: "flex",
          background: info.hex,
          color: contrastFg(info.hex),
          fontSize: 12 * f,
          fontWeight: 600,
          lineHeight: 1.2,
          paddingTop: 4 * f,
          paddingBottom: 4 * f,
          paddingLeft: 10 * f,
          paddingRight: 10 * f,
          borderRadius: 9999,
          letterSpacing: `${0.3 * f}px`,
          flexShrink: 0,
        },
        children: [info.name],
      },
    });
  }
  kids.push(
    txt(votesLine(e.totalVotes), {
      color: META,
      fontSize: 14 * f,
      fontWeight: 400,
      lineHeight: 1.2,
      flexShrink: 0,
    }),
  );
  return box(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * f,
      minHeight: 48 * f,
      flexShrink: 0,
    },
    kids,
  );
}

function listMetaLine(total: number, order: OgListInput["order"]): string {
  const noun = total === 1 ? "poll" : "polls";
  return `${total.toLocaleString("en-US")} ${noun} · ${ORDER_LABELS[order]}`;
}

function listDivider(f: number): SatoriElement {
  return box({
    display: "flex",
    height: 2 * f,
    background: SEP,
    marginTop: 8 * f,
    marginBottom: 8 * f,
    flexShrink: 0,
  });
}

function homeHeader(f: number): SatoriElement {
  const children: SatoriElement[] = [];
  if (homeLogoSrc) {
    children.push(
      img(homeLogoSrc, {
        width: 32 * f,
        height: 32 * f,
        marginTop: 4 * f,
        marginBottom: 4 * f,
        flexShrink: 0,
      }),
    );
  }
  children.push(
    txt("Marvel Discord Polls", {
      fontFamily: "Mona Sans Expanded",
      fontWeight: 700,
      color: BODY,
      fontSize: 36 * f,
      lineHeight: 1.2,
      flexShrink: 1,
    }),
  );
  return box(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      gap: 16 * f,
      flexShrink: 0,
    },
    children,
  );
}

function homeSeparator(f: number): SatoriElement {
  return box({
    display: "flex",
    height: 2 * f,
    background: SEP,
    marginTop: 16 * f,
    marginBottom: 16 * f,
    flexShrink: 0,
  });
}

function sectionLabel(text: string, f: number): SatoriElement {
  return txt(text, {
    color: META,
    fontSize: 15 * f,
    fontWeight: 600,
    lineHeight: 1.2,
    letterSpacing: `${2 * f}px`,
    marginBottom: 10 * f,
    flexShrink: 0,
  });
}

function artworkWrapper(
  art: ArtworkSlot,
  f: number,
  opts?: { marginTop?: boolean },
): SatoriElement {
  return box(
    {
      display: "flex",
      alignSelf: "center",
      width: art.width,
      height: art.height,
      flexShrink: 0,
      overflow: "hidden",
      ...(opts?.marginTop ? { marginTop: 14 * f } : {}),
    },
    [
      img(art.src as string, {
        width: "100%",
        height: "100%",
        objectFit: "cover",
      }),
    ],
  );
}

function cardShell(
  f: number,
  children: SatoriElement[],
  columnGap?: number,
): SatoriElement {
  const columnStyle: Record<string, unknown> = {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    background: CARD_BG,
    borderRadius: CARD_RADIUS * f,
    padding: CARD_PAD * f,
    boxSizing: "border-box",
    border: `${OUTLINE_WIDTH * f}px solid ${OUTLINE_COLOR}`,
  };
  if (columnGap !== undefined) columnStyle.gap = columnGap * f;
  return box(columnStyle, children);
}

export function buildPollCardElement(
  poll: OgPollInput,
  f: number,
  art?: ArtworkSlot | null,
): SatoriElement {
  const info = tagInfo(poll.tag);
  const tagFg = contrastFg(info.hex);
  const question = cleanQuestion(poll.question, POLL_Q_CAP);

  const leftChildren: SatoriElement[] = [];
  if (poll.isNew) {
    leftChildren.push(pill("NEW", RED, "#ffffff", f));
  }
  leftChildren.push(pill(info.name, info.hex, tagFg, f));
  leftChildren.push(
    txt(votesLine(poll.totalVotes), {
      color: META,
      fontSize: 13 * f,
      fontWeight: 400,
      lineHeight: 1.2,
    }),
  );

  const rightChildren: SatoriElement[] = [
    txt(BRAND_TEXT, {
      color: META,
      fontSize: 13 * f,
      fontWeight: 400,
      lineHeight: 1.2,
    }),
  ];
  if (brandLogoSrc) {
    rightChildren.push(
      img(brandLogoSrc, {
        width: 24 * f,
        height: 24 * f,
        marginTop: 3 * f,
        marginBottom: 3 * f,
      }),
    );
  }

  const header = box(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      flexShrink: 0,
    },
    [
      box(
        {
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8 * f,
        },
        leftChildren,
      ),
      box(
        {
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8 * f,
        },
        rightChildren,
      ),
    ],
  );

  const questionEl = txt(question, {
    color: BODY,
    fontSize: 42 * f,
    fontWeight: 600,
    lineHeight: 1.3,
    flexShrink: 0,
  });

  const artworkEl = art?.src
    ? artworkWrapper(art, f, { marginTop: true })
    : null;

  const cardChildren: SatoriElement[] = [header];
  if (poll.showQuestion) cardChildren.push(questionEl);
  if (artworkEl) cardChildren.push(artworkEl);

  return cardShell(f, cardChildren, 14);
}

function buildSearchLikeCard(
  list: OgListInput,
  f: number,
  layout: "search" | "tag",
): SatoriElement {
  const tag = list.tag ?? null;
  const merged = layout === "search" && tag != null;
  const entries = list.entries.slice(0, 5);

  let headerLeft: SatoriElement;
  if (layout === "tag") {
    const info = tagInfo(tag);
    headerLeft = bigPill(info.name, info.hex, f, "flex-start");
  } else {
    const title = `“${truncate(normWs(list.query ?? ""), SEARCH_TITLE_CAP)}”`;
    const titleEl = txt(title, {
      color: BODY,
      fontSize: 36 * f,
      fontWeight: 600,
      lineHeight: 1.25,
      flexShrink: 1,
      overflow: "hidden",
    });
    if (merged) {
      const info = tagInfo(tag);
      headerLeft = box(
        {
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 16 * f,
          alignSelf: "flex-start",
          flexShrink: 1,
        },
        [titleEl, bigPill(info.name, info.hex, f)],
      );
    } else {
      headerLeft = titleEl;
    }
  }

  const header = box(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      flexShrink: 0,
    },
    [headerLeft, brandGroup(f)],
  );

  const metaEl = txt(listMetaLine(list.total, list.order), {
    marginTop: 10 * f,
    color: META,
    fontSize: 15 * f,
    fontWeight: 400,
    lineHeight: 1.2,
    flexShrink: 0,
  });

  const cardChildren: SatoriElement[] = [header, metaEl];

  if (entries.length === 0) {
    cardChildren.push(
      txt("No polls found", {
        marginTop: 18 * f,
        color: META,
        fontSize: 26 * f,
        fontWeight: 400,
        lineHeight: 1.3,
        flexShrink: 0,
      }),
    );
  } else {
    cardChildren.push(listDivider(f));
    cardChildren.push(
      box(
        {
          display: "flex",
          flexDirection: "column",
          gap: 16 * f,
          flexShrink: 0,
        },
        entries.map((e, i) =>
          entryRow(e, i, f, {
            qCap: merged || layout === "tag" ? TAG_Q_CAP : SEARCH_Q_CAP,
            withTag: !merged && layout === "search",
          }),
        ),
      ),
    );
  }

  return cardShell(f, cardChildren);
}

export function buildListCardElement(
  list: OgListInput,
  f: number,
): SatoriElement {
  return buildSearchLikeCard(list, f, list.mode);
}

export function buildHomeCardElement(
  home: OgHomeInput,
  f: number,
  art?: ArtworkSlot | null,
): SatoriElement {
  const cardChildren: SatoriElement[] = [homeHeader(f)];
  const featured = home.featured;
  const info = tagInfo(featured.tag);
  const tagFg = contrastFg(info.hex);
  const question = cleanQuestion(featured.question, HOME_Q_CAP);
  const recent = home.recent.slice(0, 5);

  const tagPillEl = pill(info.name, info.hex, tagFg, f, { flexShrink: true });
  const votesEl = txt(votesLine(featured.totalVotes), {
    color: META,
    fontSize: 14 * f,
    fontWeight: 400,
    lineHeight: 1.2,
    flexShrink: 0,
  });
  const artworkEl = art?.src ? artworkWrapper(art, f) : null;

  const questionRowChildren: SatoriElement[] = [];
  if (featured.showQuestion) {
    questionRowChildren.push(
      txt(question, {
        color: BODY,
        fontSize: 28 * f,
        fontWeight: 600,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
        overflow: "hidden",
        flexShrink: 1,
      }),
    );
  }
  questionRowChildren.push(
    box({ display: "flex", flexGrow: 1, flexShrink: 1 }),
  );
  questionRowChildren.push(tagPillEl, votesEl);

  cardChildren.push(homeSeparator(f));
  cardChildren.push(sectionLabel("LATEST POLL", f));
  cardChildren.push(
    box(
      {
        display: "flex",
        flexDirection: "column",
        gap: 14 * f,
        flexShrink: 0,
      },
      [
        box(
          {
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: 12 * f,
            flexShrink: 0,
          },
          questionRowChildren,
        ),
        ...(artworkEl ? [artworkEl] : []),
      ],
    ),
  );

  if (recent.length > 0) {
    cardChildren.push(homeSeparator(f));
    cardChildren.push(sectionLabel("RECENT POLLS", f));
    cardChildren.push(
      box(
        {
          display: "flex",
          flexDirection: "column",
          gap: 16 * f,
          flexShrink: 0,
        },
        recent.map((e, k) =>
          entryRow(e, k + 1, f, { qCap: SEARCH_Q_CAP, withTag: true }),
        ),
      ),
    );
  }

  return cardShell(f, cardChildren);
}

export function buildBrandFallbackElement(f: number): SatoriElement {
  return cardShell(f, [
    homeHeader(f),
    txt(HOME_TAGLINE, {
      marginTop: 18 * f,
      color: META,
      fontSize: 17 * f,
      fontWeight: 400,
      lineHeight: 1.4,
      flexShrink: 0,
    }),
  ]);
}
