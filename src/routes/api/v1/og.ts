import { BadRequestError, NotFoundError } from "@/errors";
import type { RenderedPng } from "@/og/render";
import {
  type OgOrder,
  getOgHome,
  getOgList,
  getOgPoll,
  renderOg,
} from "@/og/service";
import { type Response, Router } from "express";
import { z } from "zod";

export const ogRouter = Router();

const RENDER_WIDTH = 2000;
const CACHE_CONTROL = "public, max-age=300, s-maxage=600";
const OG_ORDER_VALUES = [
  "newest",
  "oldest",
  "most_votes",
  "least_votes",
] as const;

const emptyToUndefined = (value: unknown) =>
  value === "" || value === undefined ? undefined : value;

const OgPollIdParamModel = z.object({
  id: z.coerce.number().int().positive(),
});

const OgTagIdParamModel = z.object({
  tagId: z.coerce.number().int().positive(),
});

const OgOrderQueryModel = z.preprocess(
  emptyToUndefined,
  z.enum(OG_ORDER_VALUES).default("newest"),
);

const OgTagQueryModel = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .regex(/^\d+$/, "tag must be a numeric id")
    .transform(Number)
    .refine((value) => value >= 1, "tag must be a positive id")
    .optional(),
);

const OgTagOrderQueryModel = z.object({ order: OgOrderQueryModel });

const OgSearchQueryModel = z
  .object({
    search: z.preprocess(
      (value) => (typeof value === "string" ? value.trim() : value),
      z.string().optional(),
    ),
    tag: OgTagQueryModel,
    order: OgOrderQueryModel,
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

async function parseOgPollId(params: unknown): Promise<number> {
  const result = await OgPollIdParamModel.safeParseAsync(params);
  if (!result.success) {
    throw new BadRequestError("Invalid OG poll id", result.error.issues);
  }
  return result.data.id;
}

async function parseOgTagId(params: unknown): Promise<number> {
  const result = await OgTagIdParamModel.safeParseAsync(params);
  if (!result.success) {
    throw new BadRequestError("Invalid OG tag id", result.error.issues);
  }
  return result.data.tagId;
}

async function parseOgOrder(query: unknown): Promise<OgOrder> {
  const result = await OgTagOrderQueryModel.safeParseAsync(query);
  if (!result.success) {
    throw new BadRequestError(
      "Invalid OG order parameter",
      result.error.issues,
    );
  }
  return result.data.order;
}

interface OgSearchQuery {
  search?: string;
  tag?: number;
  order: OgOrder;
}

async function parseOgSearchQuery(query: unknown): Promise<OgSearchQuery> {
  const result = await OgSearchQueryModel.safeParseAsync(query);
  if (!result.success) {
    throw new BadRequestError(
      "Invalid OG search parameters",
      result.error.issues,
    );
  }
  return result.data;
}

function sendOgPng(res: Response, rendered: RenderedPng): void {
  res.set("Cache-Control", CACHE_CONTROL);
  res.set("X-Render-Ms", String(Math.round(rendered.renderMs)));
  res.set("X-Final-Width", String(rendered.width));
  res.set("X-Final-Height", String(rendered.height));
  res.type("png");
  res.status(200).send(rendered.png);
}

ogRouter.get("/poll/:id.png", async (req, res) => {
  const id = await parseOgPollId(req.params);
  const poll = await getOgPoll(id);
  if (poll === null) {
    throw new NotFoundError(`Poll with id ${id} not found`);
  }
  sendOgPng(res, await renderOg("poll", poll, RENDER_WIDTH));
});

ogRouter.get("/search.png", async (req, res) => {
  const { search, tag, order } = await parseOgSearchQuery(req.query);
  const list = await getOgList({ search, tag, order });
  if (list === null) {
    throw new NotFoundError("No OG search results");
  }
  sendOgPng(res, await renderOg("search", list, RENDER_WIDTH));
});

ogRouter.get("/tag/:tagId.png", async (req, res) => {
  const tagId = await parseOgTagId(req.params);
  const order = await parseOgOrder(req.query);
  const list = await getOgList({ tag: tagId, order });
  if (list === null) {
    throw new NotFoundError(`Tag with id ${tagId} not found`);
  }
  sendOgPng(res, await renderOg("tag", list, RENDER_WIDTH));
});

ogRouter.get("/home.png", async (_req, res) => {
  const home = await getOgHome();
  const rendered =
    home === null
      ? await renderOg("brand", null, RENDER_WIDTH)
      : await renderOg("home", home, RENDER_WIDTH);
  sendOgPng(res, rendered);
});
