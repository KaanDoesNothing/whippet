import { afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Framework } from "../../src/cli/framework";
import { createBuiltApp, listenOptions, registerBuiltModules, serveBuilt } from "../../src/cli/serve-built";
import { removeProject, tempProject } from "./helpers";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

const STUB = 'throw new Error("placeholder was executed");\n';

describe("listenOptions", () => {
  test("reads PORT and HOST with defaults", () => {
    expect(listenOptions({})).toEqual({ port: 3000, hostname: "0.0.0.0" });
    expect(listenOptions({ PORT: "0", HOST: "127.0.0.1" })).toEqual({ port: 0, hostname: "127.0.0.1" });
  });

  test("refuses a PORT that is not a port", () => {
    expect(() => listenOptions({ PORT: "http" })).toThrow("PORT must be a port number");
    expect(() => listenOptions({ PORT: "70000" })).toThrow("PORT must be a port number");
  });
});

describe("registerBuiltModules", () => {
  test("answers imports of the exact bundled paths from the bundle", async () => {
    const root = tempProject({ "lib/value.ts": STUB, "lib/other.ts": "export const other = 2;\n" });
    roots.push(root);
    registerBuiltModules({ root, modules: { "lib/value.ts": { value: 1 } } });
    // Dynamic imports are untyped; the shapes are the ones the test registered or wrote.
    const built = (await import(pathToFileURL(join(root, "lib", "value.ts")).href)) as { value: number };
    expect(built.value).toBe(1);
    const other = (await import(pathToFileURL(join(root, "lib", "other.ts")).href)) as { other: number };
    expect(other.other).toBe(2);
  });

  test("wins over a .whip loader registered before it (the test preload here)", async () => {
    const root = tempProject({ "app/pages/index.whip": "p(class=) would not compile" });
    roots.push(root);
    registerBuiltModules({ root, modules: { "app/pages/index.whip": { default: "bundled" } } });
    // Typed by the module the test registered.
    const page = (await import(pathToFileURL(join(root, "app", "pages", "index.whip")).href)) as { default: string };
    expect(page.default).toBe("bundled");
  });

  test("does nothing without modules", () => {
    expect(() => {
      registerBuiltModules({ root: "/nowhere", modules: {} });
    }).not.toThrow();
  });
});

describe("createBuiltApp", () => {
  test("creates the app from bundled modules in production mode", async () => {
    const root = tempProject({ "whippet.config.ts": STUB });
    roots.push(root);
    const framework: Framework<{ title: string }> = {
      async loadConfig(dir) {
        // The config placeholder is answered by the registered bundle module, whose shape the test chose.
        const module = (await import(pathToFileURL(join(dir, "whippet.config.ts")).href)) as {
          default: { title: string };
        };
        return module.default;
      },
      createApp: (config, options) =>
        Promise.resolve(
          new Elysia().get("/", () => `${config.title} ${String(options.dev)} ${String(Bun.env.NODE_ENV)}`),
        ),
    };
    const before = process.env.NODE_ENV;
    delete process.env.NODE_ENV;
    try {
      const app = await createBuiltApp(
        { root, modules: { "whippet.config.ts": { default: { title: "built" } } } },
        framework,
      );
      expect(await (await app.handle(new Request("http://x/"))).text()).toBe("built false production");
    } finally {
      if (before === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = before;
    }
  });
});

describe("serveBuilt", () => {
  test("listens on PORT and HOST", async () => {
    const env = { PORT: Bun.env.PORT, HOST: Bun.env.HOST };
    Bun.env.PORT = "0";
    Bun.env.HOST = "127.0.0.1";
    const framework: Framework<null> = {
      loadConfig: () => Promise.resolve(null),
      createApp: () => Promise.resolve(new Elysia().get("/", () => "served")),
    };
    try {
      const app = await serveBuilt({ root: "/nowhere", modules: {} }, framework);
      try {
        expect(app.server?.hostname).toBe("127.0.0.1");
        expect(await (await fetch(app.server!.url)).text()).toBe("served");
      } finally {
        await app.stop(true);
      }
    } finally {
      for (const [key, value] of Object.entries(env)) {
        if (value === undefined) Reflect.deleteProperty(Bun.env, key);
        else Bun.env[key] = value;
      }
    }
  });
});
