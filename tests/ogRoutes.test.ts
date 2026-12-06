import type { Express } from "express";
import request from "supertest";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";

import { createApp } from "@/app";
import { FIXTURE_POLLS, type FixturePoll } from "./fixtures";

const BASE = "/api/v1/og";
const RENDER_WIDTH = 2000;
const POLL_MIN_HEIGHT = 1050;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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

function pngGet(path: string) {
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

function expectPngResponse(
  res: request.Response,
  minHeight: number,
  expectedTtl: number,
) {
  expect(res.status).toBe(200);
  expect(res.headers["content-type"]).toContain("image/png");
  expect(res.headers["cache-control"]).toBe(
    `public, max-age=${expectedTtl}, s-maxage=${expectedTtl}`,
  );
  expect(res.headers["x-final-width"]).toBe(String(RENDER_WIDTH));
  expect(Number(res.headers["x-final-height"])).toBeGreaterThanOrEqual(
    minHeight,
  );
  expect(Number(res.headers["x-render-ms"])).toBeGreaterThanOrEqual(0);
  expect(res.body).toBeInstanceOf(Buffer);
  const png = res.body as Buffer;
  expect(png.subarray(0, 8).equals(PNG_MAGIC)).toBe(true);
  expect(Number(res.headers["content-length"])).toBe(png.length);
}

describe("GET /og/poll/:id.png", () => {
  it("serves a published poll as a w2000 PNG with cache and render headers", async () => {
    const res = await pngGet(`${BASE}/poll/1.png`);
    expectPngResponse(res, POLL_MIN_HEIGHT, 86400);
  });

  it("404s an unpublished scheduled poll (future start_time)", async () => {
    const res = await request(app).get(`${BASE}/poll/3.png`);
    expect(res.status).toBe(404);
  });

  it("404s an unknown poll id", async () => {
    const res = await request(app).get(`${BASE}/poll/999.png`);
    expect(res.status).toBe(404);
  });

  it("400s a non-numeric poll id", async () => {
    const res = await request(app).get(`${BASE}/poll/abc.png`);
    expect(res.status).toBe(400);
  });
});

describe("GET /og/search.png", () => {
  it("serves a search list card PNG", async () => {
    const res = await pngGet(`${BASE}/search.png?search=P1`);
    expectPngResponse(res, 1, 86400);
  });

  it("serves a merged search+tag list card PNG", async () => {
    const res = await pngGet(`${BASE}/search.png?search=zephyr&tag=1`);
    expectPngResponse(res, 1, 86400);
  });

  it("400s an empty search with no tag", async () => {
    const res = await request(app).get(`${BASE}/search.png?search=`);
    expect(res.status).toBe(400);
  });

  it("400s a missing search with no tag", async () => {
    const res = await request(app).get(`${BASE}/search.png`);
    expect(res.status).toBe(400);
  });

  it("400s a bogus order", async () => {
    const res = await request(app).get(
      `${BASE}/search.png?search=P1&order=bogus`,
    );
    expect(res.status).toBe(400);
  });

  it("400s a non-numeric tag", async () => {
    const res = await request(app).get(`${BASE}/search.png?search=P1&tag=abc`);
    expect(res.status).toBe(400);
  });

  it("serves a tag-scoped card when only tag is present", async () => {
    const res = await pngGet(`${BASE}/search.png?tag=1`);
    expectPngResponse(res, 1, 86400);
  });
});

describe("GET /og/tag/:tagId.png", () => {
  it("serves a tag browse card PNG", async () => {
    const res = await pngGet(`${BASE}/tag/1.png`);
    expectPngResponse(res, 1, 86400);
  });

  it("400s a bogus order", async () => {
    const res = await request(app).get(`${BASE}/tag/1.png?order=bogus`);
    expect(res.status).toBe(400);
  });
});

describe("GET /og/home.png", () => {
  it("serves the home card PNG", async () => {
    const res = await pngGet(`${BASE}/home.png`);
    expectPngResponse(res, 1, 43200);
  });

  it("serves the cached brand fallback PNG when there is no home data", async () => {
    FIXTURE_POLLS.length = 0;
    const res = await pngGet(`${BASE}/home.png`);
    expectPngResponse(res, 1, 86400);
  });
});

describe("og version param", () => {
  it("returns the same render across different valid v values", async () => {
    const first = await pngGet(`${BASE}/poll/1.png?v=abc123_DEF-g`);
    expectPngResponse(first, POLL_MIN_HEIGHT, 86400);
    const second = await pngGet(`${BASE}/poll/1.png?v=other456`);
    expectPngResponse(second, POLL_MIN_HEIGHT, 86400);
    expect((second.body as Buffer).equals(first.body as Buffer)).toBe(true);
    expect(second.headers.etag).toBe(first.headers.etag);
    expect(second.headers["x-render-ms"]).toBe(first.headers["x-render-ms"]);
  });

  it("400s a 65-character v on every og route", async () => {
    const long = "a".repeat(65);
    for (const path of [
      `${BASE}/poll/1.png?v=${long}`,
      `${BASE}/search.png?search=P1&v=${long}`,
      `${BASE}/tag/1.png?v=${long}`,
      `${BASE}/home.png?v=${long}`,
    ]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(400);
    }
  });

  it("400s a v outside the version alphabet on every og route", async () => {
    for (const path of [
      `${BASE}/poll/1.png?v=bad!char`,
      `${BASE}/search.png?search=P1&v=no!pe`,
      `${BASE}/tag/1.png?v=tag!v`,
      `${BASE}/home.png?v=home!v`,
    ]) {
      const res = await request(app).get(path);
      expect(res.status).toBe(400);
    }
  });

  it("accepts a valid v on the list, tag, and home routes", async () => {
    const search = await pngGet(`${BASE}/search.png?search=P1&v=v1_a`);
    expectPngResponse(search, 1, 86400);
    const tag = await pngGet(`${BASE}/tag/1.png?v=tag_v-1`);
    expectPngResponse(tag, 1, 86400);
    const home = await pngGet(`${BASE}/home.png?v=home_v-1`);
    expectPngResponse(home, 1, 43200);
  });
});

describe("og routes are session-free", () => {
  it("sets no cookie on any og route response", async () => {
    for (const path of [
      `${BASE}/poll/1.png`,
      `${BASE}/search.png?search=P1`,
      `${BASE}/tag/1.png`,
      `${BASE}/home.png`,
    ]) {
      const res = await pngGet(path);
      expect(res.status).toBe(200);
      expect(res.headers["set-cookie"]).toBeUndefined();
    }
  });

  it("still sets a session cookie on non-og routes", async () => {
    const res = await request(app).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.headers["set-cookie"]).toBeDefined();
  });
});
