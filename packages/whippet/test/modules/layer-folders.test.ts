/**
 * Folders layers contribute besides pages (decision 0484): `app/locales`, `app/content` and `app/tasks` merged by
 * file with the project winning, and a layer's pages in the build's prerender and static checks.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { bundledFiles } from "../../src/cli/build";
import { buildPrerenderMode } from "../../src/cli/prerender";
import { staticProblems } from "../../src/cli/static";
import { loadCollection } from "../../src/content/load";
import { catalogLoader } from "../../src/i18n/messages";
import { layeredDirs, layeredTasks } from "../../src/modules/layer-dirs";
import { resolveProject } from "../../src/modules/project";
import type { WhippetConfig } from "../../src/config";
import { removeProject, tempProject } from "../cli/helpers";

const root = tempProject({
  "base/whippet.config.ts": "export default {};\n",
  "base/app/locales/en.json": JSON.stringify({ hello: "Hello from base", bye: "Bye from base" }),
  "base/app/locales/de.json": JSON.stringify({ hello: "Hallo" }),
  "base/app/content/blog/one.md": "---\ntitle: Base one\n---\n\nBase.\n",
  "base/app/content/blog/two.md": "---\ntitle: Base two\n---\n\nBase.\n",
  "base/app/tasks/cleanup.ts": "export default { run: () => 'base' };\n",
  "base/app/tasks/report.ts": "export default { run: () => 'base' };\n",
  "base/app/pages/guide.md": "---\ntitle: Guide\nprerender: true\n---\n\n# Guide\n",
  "base/app/api/ping.ts": "export const GET = () => 'pong';\n",
  "site/app/locales/en.json": JSON.stringify({ hello: "Hello from site" }),
  "site/app/content/blog/two.md": "---\ntitle: Site two\n---\n\nSite.\n",
  "site/app/tasks/cleanup.ts": "export default { run: () => 'site' };\n",
  "site/app/pages/index.whip": "p Home",
});
const site = join(root, "site");
const base = join(root, "base");
afterAll(() => {
  removeProject(root);
});
beforeAll(async () => {
  // Built inline: the config file is not imported, so the test does not depend on its module cache.
  // Only the layers are resolved here, so the options the plugin requires are left out.
  const config = { extends: "../base" } as WhippetConfig;
  await resolveProject(config, site);
});

describe("layered folders", () => {
  test("layeredDirs lists the layers' folder first and the project's last", () => {
    expect(layeredDirs(site, join(site, "app", "locales"))).toEqual([
      join(base, "app", "locales"),
      join(site, "app", "locales"),
    ]);
    // Outside the project, or in a project without layers: only the folder itself.
    expect(layeredDirs(site, join(root, "elsewhere"))).toEqual([join(root, "elsewhere")]);
    expect(layeredDirs(join(root, "nothing"), join(root, "nothing", "app"))).toEqual([join(root, "nothing", "app")]);
  });

  test("catalogs merge key by key, the project winning", async () => {
    const load = catalogLoader(layeredDirs(site, join(site, "app", "locales")));
    const en = await load("en");
    expect(en.get("hello")).toEqual([{ kind: "text", text: "Hello from site" }]);
    expect(en.get("bye")).toEqual([{ kind: "text", text: "Bye from base" }]);
    expect((await load("de")).get("hello")).toEqual([{ kind: "text", text: "Hallo" }]);
    expect((await load("fr")).size).toBe(0);
  });

  test("collections take every layer's entries, the project's file replacing a layer's", async () => {
    const posts = await loadCollection(layeredDirs(site, join(site, "app", "content")), "blog");
    const titles = posts.map((post): [string, unknown] => [post.slug, Reflect.get(post.data as object, "title")]);
    expect(titles).toEqual([
      ["one", "Base one"],
      ["two", "Site two"],
    ]);
  });

  test("tasks come from the layers too, a project task replacing a layer's of the same name", () => {
    const tasks = layeredTasks(site, join(site, "app", "tasks"));
    expect(tasks.get("cleanup")).toBe(join(site, "app", "tasks", "cleanup.ts"));
    expect(tasks.get("report")).toBe(join(base, "app", "tasks", "report.ts"));
  });
});

describe("a layer's pages in the build", () => {
  test("a layer's .md page with prerender: true turns on the marked mode", async () => {
    const files = await bundledFiles(site);
    expect(files).toContain(".whippet/layers/0/app/pages/guide.md");
    expect(await buildPrerenderMode(site, files, undefined, false)).toBe("marked");
    expect(await buildPrerenderMode(site, ["app/pages/index.whip"], undefined, false)).toBeNull();
  });

  test("a layer's server route stands in the way of a static build", async () => {
    expect((await staticProblems(site, await bundledFiles(site))).server).toEqual([
      ".whippet/layers/0/app/api/ping.ts (server route): answers only on a server; on a static host a form or fetch that calls it gets the host's 404.",
    ]);
  });
});
