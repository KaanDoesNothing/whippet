/**
 * The upload endpoint's rate limit and the cap on pending uploads (decision 0482).
 */
import { afterAll, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import { configureForms } from "../../src/forms/config";
import { pendingUploads } from "../../src/forms/pending";
import { diskUploads } from "../../src/forms/storage";
import type { Context } from "../../src/index";
import type { LiveRequestInfo } from "../../src/live/config";

const dir = mkdtempSync(join(tmpdir(), "whippet-upload-limits-"));
afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

function appWith(options: { live?: { rateLimit: (info: LiveRequestInfo) => boolean }; uploads?: object }) {
  return new Elysia().use(
    whippet({
      secret: "x".repeat(32),
      context: () => Object.create(null) as Context,
      identity: () => "visitor-1",
      production: false,
      root: dir,
      ...(options.live === undefined ? {} : { live: options.live }),
      uploads: { storage: diskUploads(join(dir, "files")), ...options.uploads },
    }),
  );
}

function upload(app: { handle: (request: Request) => Promise<Response> }) {
  const data = new FormData();
  data.append("file", new File([PNG], "me.png"));
  return app.handle(new Request("http://localhost/_whippet/upload", { method: "POST", body: data }));
}

describe("the upload endpoint", () => {
  test("calls live.rateLimit with action upload before reading, and 429 when it refuses", async () => {
    const seen: string[] = [];
    let allow = true;
    const app = appWith({
      live: {
        rateLimit: ({ action, component, request }) => {
          seen.push(`${action}:${component}:${String(request.bodyUsed)}`);
          return allow;
        },
      },
    });
    expect((await upload(app)).status).toBe(200);
    allow = false;
    const refused = await upload(app);
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ error: "Too many uploads. Try again later." });
    expect(seen).toEqual(["upload::false", "upload::false"]);
  });

  test("uploads.rateLimit wins over the live hook", async () => {
    const app = appWith({ live: { rateLimit: () => true }, uploads: { rateLimit: () => false } });
    expect((await upload(app)).status).toBe(429);
  });

  test("a visitor holding uploads.maxPending unsaved files is refused, and nothing more is stored", async () => {
    const app = appWith({ uploads: { maxPending: 2 } });
    expect((await upload(app)).status).toBe(200);
    expect((await upload(app)).status).toBe(200);
    const before = readdirSync(join(dir, "files", "tmp")).length;
    const third = await upload(app);
    expect(third.status).toBe(429);
    expect(readdirSync(join(dir, "files", "tmp")).length).toBe(before);
  });

  test("uploads.maxPending is checked at startup", () => {
    const setup = { secret: "x".repeat(32), production: false, identity: () => "a", root: dir, publicDir: null };
    expect(() => configureForms({ ...setup, uploads: { maxPending: 0 } })).toThrow(
      "whippet: uploads.maxPending: 0 must be a whole number of at least 1. Use false to turn the cap off.",
    );
    expect(() => configureForms({ ...setup, uploads: { maxPending: false } })).not.toThrow();
  });
});

describe("pendingUploads", () => {
  test("counts per owner, frees a saved upload, and drops expired ones", () => {
    const pending = pendingUploads(2);
    const later = Date.now() / 1000 + 60;
    expect(pending.take("a", "tmp/1", later)).toBe(true);
    expect(pending.take("a", "tmp/2", later)).toBe(true);
    expect(pending.take("a", "tmp/3", later)).toBe(false);
    expect(pending.take("b", "tmp/4", later)).toBe(true);
    pending.release("tmp/1");
    pending.release("tmp/unknown");
    expect(pending.take("a", "tmp/5", later)).toBe(true);

    const short = pendingUploads(1);
    expect(short.take("a", "tmp/1", Date.now() / 1000 - 1)).toBe(true);
    expect(short.take("a", "tmp/2", later)).toBe(true);
  });

  test("false turns the cap off", () => {
    const pending = pendingUploads(false);
    for (let i = 0; i < 50; i++) expect(pending.take("a", `tmp/${i.toString()}`, 0)).toBe(true);
  });
});
