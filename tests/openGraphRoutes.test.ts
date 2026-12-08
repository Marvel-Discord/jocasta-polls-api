import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "@/app";
import { FIXTURE_POLLS, type FixturePoll } from "./fixtures";

const BASE = "/api/v1/og";
const RENDER_WIDTH = 2000;
const POLL_MIN_HEIGHT = 1050;
function expectWebpHeader(image: Buffer): void {
  expect(image.subarray(0, 4).toString("latin1")).toBe("RIFF");
  expect(image.subarray(8, 12).toString("latin1")).toBe("WEBP");
}

let app: Express;

const PRISTINE_POLLS: FixturePoll[] = FIXTURE_POLLS.map((poll) => ({
  ...poll,
}));

beforeEach(() => {
  FIXTURE_POLLS.length = 0;
  FIXTURE_POLLS.push(...PRISTINE_POLLS.map((poll) => ({ ...poll })));
});

beforeAll(async () => {
  app = await createApp();
});

function openGraphGet(path: string) {
  return request(app)
    .get(path)
    .parse((res, callback) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        callback(null, Buffer.concat(chunks));
      });
    })
    .buffer(true);
}

function expectWebpResponse(
  res: request.Response,
  minHeight: number,
  expectedTtl: number,
) {
  expect(res.status).toBe(200);
  expect(res.headers["content-type"]).toContain("image/webp");
  expect(res.headers["cache-control"]).toBe(
    `public, max-age=${expectedTtl}, s-maxage=${expectedTtl}`,
  );
  expect(res.headers["x-final-width"]).toBe(String(RENDER_WIDTH));
  expect(Number(res.headers["x-final-height"])).toBeGreaterThanOrEqual(
    minHeight,
  );
  expect(Number(res.headers["x-render-ms"])).toBeGreaterThanOrEqual(0);
  expect(res.body).toBeInstanceOf(Buffer);
  const image = res.body as Buffer;
  expectWebpHeader(image);
  expect(Number(res.headers["content-length"])).toBe(image.length);
}

describe("GET /og/poll/:id.webp", () => {
  it("serves a published poll as a w2000 WebP with cache and render headers", async () => {
    const res = await openGraphGet(`${BASE}/poll/1.webp`);
    expectWebpResponse(res, POLL_MIN_HEIGHT, 86400);
  });

  it("404s an unpublished scheduled poll (future start_time)", async () => {
    const res = await request(app).get(`${BASE}/poll/3.webp`);
    expect(res.status).toBe(404);
  });

  it("404s an unknown poll id", async () => {
    const res = await request(app).get(`${BASE}/poll/999.webp`);
    expect(res.status).toBe(404);
  });

  it("400s a non-numeric poll id", async () => {
    const res = await request(app).get(`${BASE}/poll/abc.webp`);
    expect(res.status).toBe(400);
  });
});

describe("GET /og/search.webp", () => {
  it("serves a search list card WebP", async () => {
    const res = await openGraphGet(`${BASE}/search.webp?search=P1`);
    expectWebpResponse(res, 1, 86400);
  });

  it("serves a merged search+tag list card WebP", async () => {
    const res = await openGraphGet(`${BASE}/search.webp?search=zephyr&tag=1`);
    expectWebpResponse(res, 1, 86400);
  });

  it("400s an empty search with no tag", async () => {
    const res = await request(app).get(`${BASE}/search.webp?search=`);
    expect(res.status).toBe(400);
  });

  it("400s a missing search with no tag", async () => {
    const res = await request(app).get(`${BASE}/search.webp`);
    expect(res.status).toBe(400);
  });

  it("400s a bogus order", async () => {
    const res = await request(app).get(
      `${BASE}/search.webp?search=P1&order=bogus`,
    );
    expect(res.status).toBe(400);
  });

  it("400s a non-numeric tag", async () => {
    const res = await request(app).get(`${BASE}/search.webp?search=P1&tag=abc`);
    expect(res.status).toBe(400);
  });

  it("serves a tag-scoped card when only tag is present", async () => {
    const res = await openGraphGet(`${BASE}/search.webp?tag=1`);
    expectWebpResponse(res, 1, 86400);
  });
});

describe("GET /og/tag/:tagId.webp", () => {
  it("serves a tag browse card WebP", async () => {
    const res = await openGraphGet(`${BASE}/tag/1.webp`);
    expectWebpResponse(res, 1, 86400);
  });

  it("400s a bogus order", async () => {
    const res = await request(app).get(`${BASE}/tag/1.webp?order=bogus`);
    expect(res.status).toBe(400);
  });
});

describe("GET /og/home.webp", () => {
  it("serves the home card WebP", async () => {
    const res = await openGraphGet(`${BASE}/home.webp`);
    expectWebpResponse(res, 1, 43200);
  });

  it("serves the cached brand fallback WebP when there is no home data", async () => {
    FIXTURE_POLLS.length = 0;
    const res = await openGraphGet(`${BASE}/home.webp`);
    expectWebpResponse(res, 1, 86400);
  });
});

describe("OpenGraph version param", () => {
  it("returns the same render across different valid v values", async () => {
    const first = await openGraphGet(`${BASE}/poll/1.webp?v=abc123_DEF-g`);
    expectWebpResponse(first, POLL_MIN_HEIGHT, 86400);
    const second = await openGraphGet(`${BASE}/poll/1.webp?v=other456`);
    expectWebpResponse(second, POLL_MIN_HEIGHT, 86400);
    expect((second.body as Buffer).equals(first.body as Buffer)).toBe(true);
    expect(second.headers.etag).toBe(first.headers.etag);
    expect(second.headers["x-render-ms"]).toBe(first.headers["x-render-ms"]);
  });

  it("400s a 65-character v on every OpenGraph route", async () => {
    const long = "a".repeat(65);
    for (const path of [
      `${BASE}/poll/1.webp?v=${long}`,
      `${BASE}/search.webp?search=P1&v=${long}`,
      `${BASE}/tag/1.webp?v=${long}`,
      `${BASE}/home.webp?v=${long}`,
    ]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(400);
    }
  });

  it("400s a v outside the version alphabet on every OpenGraph route", async () => {
    for (const path of [
      `${BASE}/poll/1.webp?v=bad!char`,
      `${BASE}/search.webp?search=P1&v=no!pe`,
      `${BASE}/tag/1.webp?v=tag!v`,
      `${BASE}/home.webp?v=home!v`,
    ]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(400);
    }
  });

  it("accepts a valid v on the list, tag, and home routes", async () => {
    const search = await openGraphGet(`${BASE}/search.webp?search=P1&v=v1_a`);
    expectWebpResponse(search, 1, 86400);
    const tag = await openGraphGet(`${BASE}/tag/1.webp?v=tag_v-1`);
    expectWebpResponse(tag, 1, 86400);
    const home = await openGraphGet(`${BASE}/home.webp?v=home_v-1`);
    expectWebpResponse(home, 1, 43200);
  });
});

describe("OpenGraph routes are session-free", () => {
  it("sets no cookie on any OpenGraph route response", async () => {
    for (const path of [
      `${BASE}/poll/1.webp`,
      `${BASE}/search.webp?search=P1`,
      `${BASE}/tag/1.webp`,
      `${BASE}/home.webp`,
    ]) {
      const res = await openGraphGet(path);
      expect(res.status).toBe(200);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("still sets a session cookie on non-OpenGraph routes", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeDefined();
  });
});
