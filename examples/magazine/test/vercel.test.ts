/**
 * The Vercel preset build of the full edition (not deployed): the prerendered pages, feeds and search index are
 * static files for Vercel's CDN, and a refused form post reaches the function (decision 0913).
 */
import { beforeAll, expect, setDefaultTimeout, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { buildVercel } from "./builds";

setDefaultTimeout(180_000);

const output = join(import.meta.dir, "..", ".vercel", "output");
let log = "";

beforeAll(async () => {
  log = await buildVercel();
});

test("pages, feeds and the search index are static files; everything else goes to one function", async () => {
  for (const file of ["index.html", "fr/articles/kiln/index.html", "feed.xml", "fr/atom.xml", "search.json"]) {
    expect(existsSync(join(output, "static", file))).toBe(true);
  }
  expect(existsSync(join(output, "functions", "__whippet.func", "server.js"))).toBe(true);
  const config: unknown = await Bun.file(join(output, "config.json")).json();
  expect(Reflect.get(Object(config), "routes")).toContainEqual({
    src: "^/(.*)$",
    has: [{ type: "cookie", key: "__Secure-whippet-form" }],
    dest: "/__whippet",
  });
});

test("the build warns about what a function cannot do: SQLite storage and job workers", () => {
  expect(log).toContain("storage.newsletter uses the sqlite driver");
  expect(log).toContain("Job workers do not run in a Vercel function");
});
