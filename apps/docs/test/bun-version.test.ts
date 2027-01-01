/**
 * One Bun version everywhere (decision 0905): the version CI pins is the minimum the README, getting started, the
 * tutorial and the brief state, and the `engines` of whippet-lang and create-whippet.
 */
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const repo = join(import.meta.dir, "..", "..", "..");
const read = (path: string) => readFileSync(join(repo, path), "utf8");
const PAGES = [
  "README.md",
  "docs/brief.md",
  "apps/docs/app/content/docs/getting-started.md",
  "apps/docs/app/content/docs/tutorial.md",
];

test("the docs, the brief and the packages state the Bun version CI pins", () => {
  const pinned = /bun-version: (\d+\.\d+\.\d+)/.exec(read(".github/workflows/ci.yml"))?.[1] ?? "";
  expect(pinned).not.toBe("");
  const stated = PAGES.flatMap((page) =>
    [...read(page).matchAll(/Bun(?:\]\([^)]*\))? (\d+\.\d+(?:\.\d+)?) or later/g)].map((found) => ({
      page,
      version: found[1],
    })),
  );
  // Every page states it at least once, and only as the pinned version.
  expect([...new Set(stated.map((entry) => entry.page))]).toEqual(PAGES);
  expect(stated.filter((entry) => entry.version !== pinned)).toEqual([]);
  for (const manifest of ["packages/whippet/package.json", "packages/create-whippet/package.json"]) {
    const engines: unknown = Reflect.get(JSON.parse(read(manifest)) as object, "engines"); // A package.json is an object.
    expect({ manifest, engines }).toEqual({ manifest, engines: { bun: `>=${pinned}` } });
  }
});
