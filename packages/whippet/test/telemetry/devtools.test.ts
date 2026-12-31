/**
 * The DevTools waterfall (decision 0729): under `whippet dev` the plugin records every request's spans without an
 * exporter, and the app process's data endpoint answers them for the page's trace.
 */
import { afterAll, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { whippet } from "../../src/elysia";
import type { Context } from "../../src/index";
import { DEVTOOLS_DATA_PATH, DEVTOOLS_TOKEN_HEADER, devtoolsData } from "../../src/devtools/child";
import { disableTracing, enableTracing } from "../../src/devtools/trace";
import { stopTelemetry } from "../../src/telemetry/runtime";
import type { WaterfallRow } from "../../src/telemetry/waterfall";

const root = mkdtempSync(join(import.meta.dir, ".project-"));
mkdirSync(join(root, "app/pages"), { recursive: true });
writeFileSync(join(root, "app/pages/index.whip"), `@route\n  load greeting = "hi"\n\np {greeting}\n`);

afterAll(async () => {
  disableTracing();
  await stopTelemetry();
  rmSync(root, { recursive: true, force: true });
});

test("the page's spans come back with its DevTools trace", async () => {
  enableTracing(root);
  const app = new Elysia().use(
    whippet({
      secret: "x".repeat(32),
      context: () => Object.create(null) as Context,
      identity: () => "guest",
      production: false,
      root,
      pages: "app/pages",
    }),
  );
  const response = await app.handle(new Request("http://localhost/"));
  // The status and the element, not just "hi": an error page naming "Whippet" contains that too.
  expect(response.status).toBe(200);
  expect(await response.text()).toContain("<p>hi</p>");
  const id = /trace;desc="([^"]+)"/.exec(response.headers.get("server-timing") ?? "")?.[1] ?? "";
  await Bun.sleep(30);
  const answer = await devtoolsData(
    new Request(`http://127.0.0.1${DEVTOOLS_DATA_PATH}?trace=${id}`, { headers: { [DEVTOOLS_TOKEN_HEADER]: "t" } }),
    "t",
  );
  const body: unknown = await answer?.json();
  // The endpoint's own JSON: `waterfall` is a list of rows.
  const rows = Reflect.get(body as object, "waterfall") as WaterfallRow[];
  expect(rows.map((row) => [row.name, row.depth])).toEqual([
    ["GET /", 0],
    ["load", 1],
    ["render", 1],
  ]);
});
