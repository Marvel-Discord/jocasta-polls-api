import { BadRequestError, NotFoundError } from "@/errors";
import {
  OPEN_GRAPH_RENDER_WIDTH,
  type OpenGraphOrder,
  type OpenGraphRenderResult,
  getOpenGraphHome,
  getOpenGraphList,
  getOpenGraphPoll,
  renderOpenGraph,
} from "@/opengraph/service";
import { type Response, Router } from "express";
import { z } from "zod";

export const openGraphRouter = Router();
const OPEN_GRAPH_ORDER_VALUES = [
  "newest",
  "oldest",
  "most_votes",
  "least_votes",
] as const;

const emptyToUndefined = (value: unknown) =>
  value === "" || value === undefined ? undefined : value;

const OpenGraphVersionValueModel = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .regex(
      /^[A-Za-z0-9_-]{1,64}$/,
      "v must be 1-64 letters, digits, underscores, or hyphens",
    )
    .optional(),
);

const OpenGraphVersionQueryModel = z.object({
  v: OpenGraphVersionValueModel,
});

const OpenGraphPollIdParamModel = z.object({
  id: z.coerce.number().int().positive(),
});

const OpenGraphTagIdParamModel = z.object({
  tagId: z.coerce.number().int().positive(),
});

const OpenGraphOrderQueryModel = z.preprocess(
  emptyToUndefined,
  z.enum(OPEN_GRAPH_ORDER_VALUES).default("newest"),
);

const OpenGraphTagQueryModel = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .regex(/^\d+$/, "tag must be a numeric id")
    .transform(Number)
    .refine((value) => value >= 1, "tag must be a positive id")
    .optional(),
);

const OpenGraphTagOrderQueryModel = z.object({
  order: OpenGraphOrderQueryModel,
  v: OpenGraphVersionValueModel,
});

const OpenGraphSearchQueryModel = z
  .object({
    search: z.preprocess(
      (value) => (typeof value === "string" ? value.trim() : value),
      z.string().optional(),
    ),
    tag: OpenGraphTagQueryModel,
    order: OpenGraphOrderQueryModel,
    v: OpenGraphVersionValueModel,
  })
  .refine(
    (data) =>
      (data.search !== undefined && data.search !== "") ||
      data.tag !== undefined,
    {
      message: "'search' is required when 'tag' is absent",
      path: ["search"],
    },
  );

async function parseOpenGraphPollId(params: unknown): Promise<number> {
  const result = await OpenGraphPollIdParamModel.safeParseAsync(params);
  if (!result.success) {
    throw new BadRequestError("Invalid OG poll id", result.error.issues);
  }
  return result.data.id;
}

async function parseOpenGraphTagId(params: unknown): Promise<number> {
  const result = await OpenGraphTagIdParamModel.safeParseAsync(params);
  if (!result.success) {
    throw new BadRequestError("Invalid OG tag id", result.error.issues);
  }
  return result.data.tagId;
}

async function parseOpenGraphOrder(query: unknown): Promise<OpenGraphOrder> {
  const result = await OpenGraphTagOrderQueryModel.safeParseAsync(query);
  if (!result.success) {
    throw new BadRequestError(
      "Invalid OG order parameter",
      result.error.issues,
    );
  }
  return result.data.order;
}

interface OpenGraphSearchQuery {
  search?: string;
  tag?: number;
  order: OpenGraphOrder;
}

async function parseOpenGraphSearchQuery(
  query: unknown,
): Promise<OpenGraphSearchQuery> {
  const result = await OpenGraphSearchQueryModel.safeParseAsync(query);
  if (!result.success) {
    throw new BadRequestError(
      "Invalid OG search parameters",
      result.error.issues,
    );
  }
  return result.data;
}

async function parseOpenGraphVersion(query: unknown): Promise<void> {
  const result = await OpenGraphVersionQueryModel.safeParseAsync(query);
  if (!result.success) {
    throw new BadRequestError(
      "Invalid OG version parameter",
      result.error.issues,
    );
  }
}

function sendOpenGraphImage(
  res: Response,
  rendered: OpenGraphRenderResult,
): void {
  res.set(
    "Cache-Control",
    `public, max-age=${rendered.cacheTtlSeconds}, s-maxage=${rendered.cacheTtlSeconds}`,
  );
  res.set("X-Render-Ms", String(Math.round(rendered.renderMs)));
  res.set("X-Final-Width", String(rendered.width));
  res.set("X-Final-Height", String(rendered.height));
  res.type("webp");
  res.status(200).send(rendered.image);
}

openGraphRouter.get("/poll/:id.webp", async (req, res) => {
  await parseOpenGraphVersion(req.query);
  const id = await parseOpenGraphPollId(req.params);
  const poll = await getOpenGraphPoll(id);
  if (poll === null) {
    throw new NotFoundError(`Poll with id ${id} not found`);
  }
  sendOpenGraphImage(
    res,
    await renderOpenGraph("poll", poll, OPEN_GRAPH_RENDER_WIDTH),
  );
});

openGraphRouter.get("/search.webp", async (req, res) => {
  const { search, tag, order } = await parseOpenGraphSearchQuery(req.query);
  const list = await getOpenGraphList({ search, tag, order });
  if (list === null) {
    throw new NotFoundError("No OG search results");
  }
  sendOpenGraphImage(
    res,
    await renderOpenGraph("search", list, OPEN_GRAPH_RENDER_WIDTH),
  );
});

openGraphRouter.get("/tag/:tagId.webp", async (req, res) => {
  const tagId = await parseOpenGraphTagId(req.params);
  const order = await parseOpenGraphOrder(req.query);
  const list = await getOpenGraphList({ tag: tagId, order });
  if (list === null) {
    throw new NotFoundError(`Tag with id ${tagId} not found`);
  }
  sendOpenGraphImage(
    res,
    await renderOpenGraph("tag", list, OPEN_GRAPH_RENDER_WIDTH),
  );
});

openGraphRouter.get("/home.webp", async (req, res) => {
  await parseOpenGraphVersion(req.query);
  const home = await getOpenGraphHome();
  const rendered =
    home === null
      ? await renderOpenGraph("brand", null, OPEN_GRAPH_RENDER_WIDTH)
      : await renderOpenGraph("home", home, OPEN_GRAPH_RENDER_WIDTH);
  sendOpenGraphImage(res, rendered);
});
