import { afterEach, describe, expect, test } from "bun:test";
import { Elysia, type AnyElysia } from "elysia";
import { join } from "node:path";
import { buildApp, importFramework, type Framework } from "../../src/cli/framework";
import { applyServer, listFiles, serverEntry } from "../../src/cli/project";
import { FAKE_FRAMEWORK, removeProject, tempProject } from "./helpers";

const roots: string[] = [];
const project = (files: Record<string, string>): string => {
  const root = tempProject(files);
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

describe("listFiles", () => {
  test("finds files by extension, sorted, skipping dependencies, output and dot folders", async () => {
    const root = project({
      "b.whip": "",
      "app/pages/index.whip": "",
      "app/pages/notes.md": "",
      "node_modules/x/y.whip": "",
      "dist/app/pages/index.whip": "",
      ".whippet/types/a.whip": "",
      ".cache/z.whip": "",
    });
    const found = await listFiles(root, ".whip");
    expect(found).toEqual([join(root, "app", "pages", "index.whip"), join(root, "b.whip")]);
  });
});

describe("serverEntry", () => {
  test("is app/server.ts when it exists", () => {
    expect(serverEntry(project({ "app/pages/index.whip": "" }))).toBeNull();
    const root = project({ "app/server.ts": "" });
    expect(serverEntry(root)).toBe(join(root, "app", "server.ts"));
  });
});

describe("applyServer", () => {
  const app = (): AnyElysia => new Elysia().get("/", () => "page");

  test("mounts an exported Elysia instance", async () => {
    const extended = await applyServer(app(), { default: new Elysia().get("/api", () => "api") }, "app/server.ts");
    expect(await (await extended.handle(new Request("http://x/api"))).text()).toBe("api");
    expect(await (await extended.handle(new Request("http://x/"))).text()).toBe("page");
  });

  test("calls an exported function with the app", async () => {
    const extended = await applyServer(
      app(),
      { default: (base: AnyElysia) => Promise.resolve(base.get("/api", () => "fn")) },
      "app/server.ts",
    );
    expect(await (await extended.handle(new Request("http://x/api"))).text()).toBe("fn");
  });

  test("explains a function that returns something else", async () => {
    await expect(applyServer(app(), { default: () => 42 }, "app/server.ts")).rejects.toThrow(
      "must return the Elysia app it received",
    );
  });

  test("explains a missing or wrong default export", async () => {
    await expect(applyServer(app(), { other: 1 }, "app/server.ts")).rejects.toThrow("must default-export");
    await expect(applyServer(app(), null, "app/server.ts")).rejects.toThrow("must default-export");
  });
});

describe("buildApp", () => {
  test("loads the config, creates the app and applies app/server.ts", async () => {
    const root = project({
      "app/server.ts": 'export default (app) => app.get("/api", () => "from server.ts");\n',
    });
    // The fake framework imports the project's .whip files, which this process compiles only for the repository
    // root (the test preload); the subprocess tests use it. Here a framework without templates does.
    const framework: Framework<{ title: string }> = {
      loadConfig: () => Promise.resolve({ title: "page" }),
      createApp: (config, options) =>
        Promise.resolve(new Elysia().get("/", () => config.title).get("/dev", () => String(options.dev))),
    };
    const app = await buildApp(framework, root, true);
    expect(await (await app.handle(new Request("http://x/"))).text()).toBe("page");
    expect(await (await app.handle(new Request("http://x/api"))).text()).toBe("from server.ts");
    expect(await (await app.handle(new Request("http://x/dev"))).text()).toBe("true");
  });

  test("passes the config from loadConfig to createApp", async () => {
    const seen: unknown[] = [];
    const framework: Framework<{ name: string }> = {
      loadConfig: (root) => Promise.resolve({ name: root }),
      createApp: (config, options) => {
        seen.push(config, options);
        return Promise.resolve(new Elysia());
      },
    };
    const root = project({});
    await buildApp(framework, root, false);
    expect(seen).toEqual([{ name: root }, { root, dev: false }]);
  });
});

describe("importFramework", () => {
  test("returns a module with loadConfig and createApp", async () => {
    const framework = await importFramework(FAKE_FRAMEWORK);
    expect(typeof framework.createApp).toBe("function");
  });

  test("refuses a module without loadConfig and createApp", async () => {
    await expect(importFramework(join(import.meta.dir, "helpers.ts"))).rejects.toThrow(
      "must export the functions loadConfig and createApp",
    );
  });
});
