/**
 * The health endpoint (decision 0303): `health: true` answers `GET <path>/health` before sessions and routing.
 */
import { describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { healthCheck } from "../../src/server/health";

const SECRET = "test-secret-".padEnd(64, "0");
// The plugin needs a context; these tests never read it.
const emptyContext = (): Context => Object.create(null) as Context;

const app = (options: { health?: boolean; path?: string }) =>
  new Elysia().use(whippet({ secret: SECRET, context: emptyContext, session: {}, ...options }));

describe("healthCheck", () => {
  const health = healthCheck("/_whippet", () => "build-1");

  test("answers GET and HEAD on <path>/health, with or without a query", async () => {
    const response = health(new Request("http://localhost/_whippet/health?probe=1"));
    expect(response?.status).toBe(200);
    expect(response?.headers.get("content-type")).toBe("application/json; charset=utf-8");
    expect(response?.headers.get("cache-control")).toBe("no-store");
    const body = (await response?.json()) as { status: string; buildId: string; uptime: number };
    expect(body.status).toBe("ok");
    expect(body.buildId).toBe("build-1");
    expect(body.uptime).toBeGreaterThanOrEqual(0);
    const head = health(new Request("http://localhost/_whippet/health", { method: "HEAD" }));
    expect(head?.status).toBe(200);
    expect(await head?.text()).toBe("");
  });

  test("ignores other paths and methods", () => {
    expect(health(new Request("http://localhost/_whippet/healthz"))).toBeNull();
    expect(health(new Request("http://localhost/health"))).toBeNull();
    expect(health(new Request("http://localhost/_whippet/health", { method: "POST" }))).toBeNull();
  });
});

describe("whippet({ health })", () => {
  test("is off by default", async () => {
    const response = await app({}).handle(new Request("http://localhost/_whippet/health"));
    expect(response.status).toBe(404);
  });

  test("answers with the build id of live snapshots, without opening a session", async () => {
    const previous = Bun.env.WHIPPET_BUILD_ID;
    Bun.env.WHIPPET_BUILD_ID = "build-from-env";
    try {
      const response = await app({ health: true }).handle(new Request("http://localhost/_whippet/health"));
      expect(response.status).toBe(200);
      expect(((await response.json()) as { buildId: string }).buildId).toBe("build-from-env");
      expect(response.headers.get("set-cookie")).toBeNull();
      // Security headers still apply (decision 0202).
      expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    } finally {
      if (previous === undefined) delete Bun.env.WHIPPET_BUILD_ID;
      else Bun.env.WHIPPET_BUILD_ID = previous;
    }
  });

  test("follows the plugin's path", async () => {
    const custom = app({ health: true, path: "/internal" });
    expect((await custom.handle(new Request("http://localhost/internal/health"))).status).toBe(200);
    expect((await custom.handle(new Request("http://localhost/_whippet/health"))).status).toBe(404);
  });
});
