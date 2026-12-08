import type { ArtworkSlot } from "@/opengraph/artwork";
import { getLogoSrc } from "@/opengraph/logo";
import { BASE_WIDTH, type SatoriElement } from "@/opengraph/render";

export interface OpenGraphPollInput {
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

export interface OpenGraphListEntry {
  id: number;
  question: string;
  tag: { name: string; colour: number | null } | null;
  totalVotes: number;
  startTime: Date | null;
}

export interface OpenGraphListInput {
  mode: "search" | "tag";
  query?: string;
  tag?: { name: string; colour: number | null };
  order: "newest" | "oldest" | "most_votes" | "least_votes";
  total: number;
  entries: OpenGraphListEntry[];
}

export interface OpenGraphHomeInput {
  featured: OpenGraphPollInput;
  recent: OpenGraphListEntry[];
}

type OpenGraphTag = { name: string; colour: number | null } | null | undefined;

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
const POLL_QUESTION_CAP = 150;
const SEARCH_TITLE_CAP = 60;
const SEARCH_QUESTION_CAP = 64;
const TAG_QUESTION_CAP = 80;
const HOME_QUESTION_CAP = 75;
const HOME_TAGLINE = "Vote on Marvel polls — created by the Marvel Discord";
const ORDER_LABELS: Record<OpenGraphListInput["order"], string> = {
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

function truncate(text: string, max: number): string {
  const str = String(text ?? "");
  if (str.length <= max) return str;
  return `${str.slice(0, max - 1).replace(/\s+$/, "")}…`;
}

function stripMarkdown(text: string): string {
  return String(text ?? "").replace(/[*_#`]/g, "");
}

function stripMentions(text: string): string {
  return String(text ?? "").replace(/<@!?(\d+)>/g, "@user");
}

function normalizeWhitespace(text: string): string {
  return String(text ?? "")
    .replace(/\s+/g, " ")
    .trim();
}

function cleanQuestion(question: string, cap: number): string {
  return truncate(
    stripMarkdown(stripMentions(normalizeWhitespace(question))),
    cap,
  );
}

function hexFromInt(colourInt: number): string {
  return `#${Number(colourInt).toString(16).padStart(6, "0")}`;
}

function contrastForeground(hex: string): string {
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  return (red * 299 + green * 587 + blue * 114) / 1000 > 128
    ? "#000000"
    : "#ffffff";
}

function tagInfo(tag: OpenGraphTag): { name: string; hex: string } {
  return {
    name: tag?.name || "poll",
    hex: tag != null && tag.colour != null ? hexFromInt(tag.colour) : RED,
  };
}

function boxElement(
  style: Record<string, unknown>,
  children?: SatoriElement[],
): SatoriElement {
  return children
    ? { type: "div", props: { style, children } }
    : { type: "div", props: { style } };
}

function textElement(
  text: string,
  style: Record<string, unknown>,
): SatoriElement {
  return {
    type: "div",
    props: { style: { display: "flex", ...style }, children: [text] },
  };
}

function imageElement(
  src: string,
  style: Record<string, unknown>,
): SatoriElement {
  return { type: "img", props: { src, style } };
}

function votesLine(totalVotes: number): string {
  return `${totalVotes.toLocaleString("en-US")} votes`;
}

function statusPillElement(
  text: string,
  bg: string,
  fg: string,
  scaleFactor: number,
  opts?: { flexShrink?: boolean },
): SatoriElement {
  const style: Record<string, unknown> = {
    display: "flex",
    background: bg,
    color: fg,
    fontSize: 13 * scaleFactor,
    fontWeight: 600,
    lineHeight: 1.2,
    paddingTop: 5 * scaleFactor,
    paddingBottom: 5 * scaleFactor,
    paddingLeft: 8 * scaleFactor,
    paddingRight: 8 * scaleFactor,
    borderRadius: 9999,
    letterSpacing: `${0.3 * scaleFactor}px`,
  };
  if (opts?.flexShrink) style.flexShrink = 0;
  return { type: "div", props: { style, children: [text] } };
}

function bigTagPillElement(
  name: string,
  hex: string,
  scaleFactor: number,
  alignSelf?: string,
): SatoriElement {
  return {
    type: "div",
    props: {
      style: {
        display: "flex",
        ...(alignSelf ? { alignSelf } : {}),
        background: hex,
        color: contrastForeground(hex),
        fontSize: 30 * scaleFactor,
        fontWeight: 600,
        lineHeight: 1.2,
        paddingTop: 8 * scaleFactor,
        paddingBottom: 8 * scaleFactor,
        paddingLeft: 20 * scaleFactor,
        paddingRight: 20 * scaleFactor,
        borderRadius: 9999,
        flexShrink: 0,
      },
      children: [name],
    },
  };
}

function brandGroup(scaleFactor: number): SatoriElement {
  const children: SatoriElement[] = [
    textElement(BRAND_TEXT, {
      color: META,
      fontSize: 13 * scaleFactor,
      fontWeight: 400,
      lineHeight: 1.2,
    }),
  ];
  if (brandLogoSrc) {
    children.push(
      imageElement(brandLogoSrc, {
        width: 24 * scaleFactor,
        height: 24 * scaleFactor,
        marginTop: 3 * scaleFactor,
        marginBottom: 3 * scaleFactor,
      }),
    );
  }
  return boxElement(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      gap: 8 * scaleFactor,
      flexShrink: 0,
    },
    children,
  );
}

function entryRow(
  entry: OpenGraphListEntry,
  index: number,
  scaleFactor: number,
  opts: { questionCap: number; withTag: boolean },
): SatoriElement {
  const info = tagInfo(entry.tag);
  const question = cleanQuestion(entry.question, opts.questionCap);
  const kids: SatoriElement[] = [
    textElement(`${index + 1}.`, {
      width: 44 * scaleFactor,
      flexShrink: 0,
      color: META,
      opacity: 0.5,
      fontSize: 22 * scaleFactor,
      fontWeight: 800,
      lineHeight: 1.2,
    }),
    textElement(question, {
      color: BODY,
      fontSize: 26 * scaleFactor,
      fontWeight: 600,
      lineHeight: 1.2,
      whiteSpace: "nowrap",
      overflow: "hidden",
      flexShrink: 1,
    }),
    boxElement({ display: "flex", flexGrow: 1, flexShrink: 1 }),
  ];
  if (opts.withTag) {
    kids.push({
      type: "div",
      props: {
        style: {
          display: "flex",
          background: info.hex,
          color: contrastForeground(info.hex),
          fontSize: 12 * scaleFactor,
          fontWeight: 600,
          lineHeight: 1.2,
          paddingTop: 4 * scaleFactor,
          paddingBottom: 4 * scaleFactor,
          paddingLeft: 10 * scaleFactor,
          paddingRight: 10 * scaleFactor,
          borderRadius: 9999,
          letterSpacing: `${0.3 * scaleFactor}px`,
          flexShrink: 0,
        },
        children: [info.name],
      },
    });
  }
  kids.push(
    textElement(votesLine(entry.totalVotes), {
      color: META,
      fontSize: 14 * scaleFactor,
      fontWeight: 400,
      lineHeight: 1.2,
      flexShrink: 0,
    }),
  );
  return boxElement(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      gap: 12 * scaleFactor,
      minHeight: 48 * scaleFactor,
      flexShrink: 0,
    },
    kids,
  );
}

function listMetaLine(
  total: number,
  order: OpenGraphListInput["order"],
): string {
  const noun = total === 1 ? "poll" : "polls";
  return `${total.toLocaleString("en-US")} ${noun} · ${ORDER_LABELS[order]}`;
}

function listDivider(scaleFactor: number): SatoriElement {
  return boxElement({
    display: "flex",
    height: 2 * scaleFactor,
    background: SEP,
    marginTop: 8 * scaleFactor,
    marginBottom: 8 * scaleFactor,
    flexShrink: 0,
  });
}

function homeHeader(scaleFactor: number): SatoriElement {
  const children: SatoriElement[] = [];
  if (homeLogoSrc) {
    children.push(
      imageElement(homeLogoSrc, {
        width: 32 * scaleFactor,
        height: 32 * scaleFactor,
        marginTop: 4 * scaleFactor,
        marginBottom: 4 * scaleFactor,
        flexShrink: 0,
      }),
    );
  }
  children.push(
    textElement("Marvel Discord Polls", {
      fontFamily: "Mona Sans Expanded",
      fontWeight: 700,
      color: BODY,
      fontSize: 36 * scaleFactor,
      lineHeight: 1.2,
      flexShrink: 1,
    }),
  );
  return boxElement(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      gap: 16 * scaleFactor,
      flexShrink: 0,
    },
    children,
  );
}

function homeSeparator(scaleFactor: number): SatoriElement {
  return boxElement({
    display: "flex",
    height: 2 * scaleFactor,
    background: SEP,
    marginTop: 16 * scaleFactor,
    marginBottom: 16 * scaleFactor,
    flexShrink: 0,
  });
}

function sectionLabel(text: string, scaleFactor: number): SatoriElement {
  return textElement(text, {
    color: META,
    fontSize: 15 * scaleFactor,
    fontWeight: 600,
    lineHeight: 1.2,
    letterSpacing: `${2 * scaleFactor}px`,
    marginBottom: 10 * scaleFactor,
    flexShrink: 0,
  });
}

function artworkWrapper(
  art: ArtworkSlot,
  scaleFactor: number,
  opts?: { marginTop?: boolean },
): SatoriElement {
  return boxElement(
    {
      display: "flex",
      alignSelf: "center",
      width: art.width,
      height: art.height,
      flexShrink: 0,
      overflow: "hidden",
      ...(opts?.marginTop ? { marginTop: 14 * scaleFactor } : {}),
    },
    [
      imageElement(art.src as string, {
        width: "100%",
        height: "100%",
        objectFit: "cover",
      }),
    ],
  );
}

function cardShell(
  scaleFactor: number,
  children: SatoriElement[],
  columnGap?: number,
): SatoriElement {
  const columnStyle: Record<string, unknown> = {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    background: CARD_BG,
    borderRadius: CARD_RADIUS * scaleFactor,
    padding: CARD_PAD * scaleFactor,
    boxSizing: "border-box",
    border: `${OUTLINE_WIDTH * scaleFactor}px solid ${OUTLINE_COLOR}`,
  };
  if (columnGap !== undefined) columnStyle.gap = columnGap * scaleFactor;
  return boxElement(columnStyle, children);
}

export function buildPollCardElement(
  poll: OpenGraphPollInput,
  scaleFactor: number,
  art?: ArtworkSlot | null,
): SatoriElement {
  const info = tagInfo(poll.tag);
  const tagFg = contrastForeground(info.hex);
  const question = cleanQuestion(poll.question, POLL_QUESTION_CAP);

  const leftChildren: SatoriElement[] = [];
  if (poll.isNew) {
    leftChildren.push(statusPillElement("NEW", RED, "#ffffff", scaleFactor));
  }
  leftChildren.push(statusPillElement(info.name, info.hex, tagFg, scaleFactor));
  leftChildren.push(
    textElement(votesLine(poll.totalVotes), {
      color: META,
      fontSize: 13 * scaleFactor,
      fontWeight: 400,
      lineHeight: 1.2,
    }),
  );

  const rightChildren: SatoriElement[] = [
    textElement(BRAND_TEXT, {
      color: META,
      fontSize: 13 * scaleFactor,
      fontWeight: 400,
      lineHeight: 1.2,
    }),
  ];
  if (brandLogoSrc) {
    rightChildren.push(
      imageElement(brandLogoSrc, {
        width: 24 * scaleFactor,
        height: 24 * scaleFactor,
        marginTop: 3 * scaleFactor,
        marginBottom: 3 * scaleFactor,
      }),
    );
  }

  const header = boxElement(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      flexShrink: 0,
    },
    [
      boxElement(
        {
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8 * scaleFactor,
        },
        leftChildren,
      ),
      boxElement(
        {
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 8 * scaleFactor,
        },
        rightChildren,
      ),
    ],
  );

  const questionEl = textElement(question, {
    color: BODY,
    fontSize: 42 * scaleFactor,
    fontWeight: 600,
    lineHeight: 1.3,
    flexShrink: 0,
  });

  const artworkEl = art?.src
    ? artworkWrapper(art, scaleFactor, { marginTop: true })
    : null;

  const cardChildren: SatoriElement[] = [header];
  if (poll.showQuestion) cardChildren.push(questionEl);
  if (artworkEl) cardChildren.push(artworkEl);

  return cardShell(scaleFactor, cardChildren, 14);
}

function buildSearchLikeCard(
  list: OpenGraphListInput,
  scaleFactor: number,
  layout: "search" | "tag",
): SatoriElement {
  const tag = list.tag ?? null;
  const merged = layout === "search" && tag != null;
  const entries = list.entries.slice(0, 5);

  let headerLeft: SatoriElement;
  if (layout === "tag") {
    const info = tagInfo(tag);
    headerLeft = bigTagPillElement(
      info.name,
      info.hex,
      scaleFactor,
      "flex-start",
    );
  } else {
    const title = `“${truncate(normalizeWhitespace(list.query ?? ""), SEARCH_TITLE_CAP)}”`;
    const titleEl = textElement(title, {
      color: BODY,
      fontSize: 36 * scaleFactor,
      fontWeight: 600,
      lineHeight: 1.25,
      flexShrink: 1,
      overflow: "hidden",
    });
    if (merged) {
      const info = tagInfo(tag);
      headerLeft = boxElement(
        {
          display: "flex",
          flexDirection: "row",
          alignItems: "center",
          gap: 16 * scaleFactor,
          alignSelf: "flex-start",
          flexShrink: 1,
        },
        [titleEl, bigTagPillElement(info.name, info.hex, scaleFactor)],
      );
    } else {
      headerLeft = titleEl;
    }
  }

  const header = boxElement(
    {
      display: "flex",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      flexShrink: 0,
    },
    [headerLeft, brandGroup(scaleFactor)],
  );

  const metaEl = textElement(listMetaLine(list.total, list.order), {
    marginTop: 10 * scaleFactor,
    color: META,
    fontSize: 15 * scaleFactor,
    fontWeight: 400,
    lineHeight: 1.2,
    flexShrink: 0,
  });

  const cardChildren: SatoriElement[] = [header, metaEl];

  if (entries.length === 0) {
    cardChildren.push(
      textElement("No polls found", {
        marginTop: 18 * scaleFactor,
        color: META,
        fontSize: 26 * scaleFactor,
        fontWeight: 400,
        lineHeight: 1.3,
        flexShrink: 0,
      }),
    );
  } else {
    cardChildren.push(listDivider(scaleFactor));
    cardChildren.push(
      boxElement(
        {
          display: "flex",
          flexDirection: "column",
          gap: 16 * scaleFactor,
          flexShrink: 0,
        },
        entries.map((entry, index) =>
          entryRow(entry, index, scaleFactor, {
            questionCap:
              merged || layout === "tag"
                ? TAG_QUESTION_CAP
                : SEARCH_QUESTION_CAP,
            withTag: !merged && layout === "search",
          }),
        ),
      ),
    );
  }

  return cardShell(scaleFactor, cardChildren);
}

export function buildListCardElement(
  list: OpenGraphListInput,
  scaleFactor: number,
): SatoriElement {
  return buildSearchLikeCard(list, scaleFactor, list.mode);
}

export function buildHomeCardElement(
  home: OpenGraphHomeInput,
  scaleFactor: number,
  art?: ArtworkSlot | null,
): SatoriElement {
  const cardChildren: SatoriElement[] = [homeHeader(scaleFactor)];
  const featured = home.featured;
  const info = tagInfo(featured.tag);
  const tagFg = contrastForeground(info.hex);
  const question = cleanQuestion(featured.question, HOME_QUESTION_CAP);
  const recent = home.recent.slice(0, 5);

  const tagPillEl = statusPillElement(info.name, info.hex, tagFg, scaleFactor, {
    flexShrink: true,
  });
  const votesEl = textElement(votesLine(featured.totalVotes), {
    color: META,
    fontSize: 14 * scaleFactor,
    fontWeight: 400,
    lineHeight: 1.2,
    flexShrink: 0,
  });
  const artworkEl = art?.src ? artworkWrapper(art, scaleFactor) : null;

  const questionRowChildren: SatoriElement[] = [];
  if (featured.showQuestion) {
    questionRowChildren.push(
      textElement(question, {
        color: BODY,
        fontSize: 28 * scaleFactor,
        fontWeight: 600,
        lineHeight: 1.2,
        whiteSpace: "nowrap",
        overflow: "hidden",
        flexShrink: 1,
      }),
    );
  }
  questionRowChildren.push(
    boxElement({ display: "flex", flexGrow: 1, flexShrink: 1 }),
  );
  questionRowChildren.push(tagPillEl, votesEl);

  cardChildren.push(homeSeparator(scaleFactor));
  cardChildren.push(sectionLabel("LATEST POLL", scaleFactor));
  cardChildren.push(
    boxElement(
      {
        display: "flex",
        flexDirection: "column",
        gap: 14 * scaleFactor,
        flexShrink: 0,
      },
      [
        boxElement(
          {
            display: "flex",
            flexDirection: "row",
            alignItems: "center",
            gap: 12 * scaleFactor,
            flexShrink: 0,
          },
          questionRowChildren,
        ),
        ...(artworkEl ? [artworkEl] : []),
      ],
    ),
  );

  if (recent.length > 0) {
    cardChildren.push(homeSeparator(scaleFactor));
    cardChildren.push(sectionLabel("RECENT POLLS", scaleFactor));
    cardChildren.push(
      boxElement(
        {
          display: "flex",
          flexDirection: "column",
          gap: 16 * scaleFactor,
          flexShrink: 0,
        },
        recent.map((entry, index) =>
          entryRow(entry, index + 1, scaleFactor, {
            questionCap: SEARCH_QUESTION_CAP,
            withTag: true,
          }),
        ),
      ),
    );
  }

  return cardShell(scaleFactor, cardChildren);
}

export function buildBrandFallbackElement(scaleFactor: number): SatoriElement {
  return cardShell(scaleFactor, [
    homeHeader(scaleFactor),
    textElement(HOME_TAGLINE, {
      marginTop: 18 * scaleFactor,
      color: META,
      fontSize: 17 * scaleFactor,
      fontWeight: 400,
      lineHeight: 1.4,
      flexShrink: 0,
    }),
  ]);
}
