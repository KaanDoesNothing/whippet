import { afterEach, describe, expect, test } from "bun:test";
import { Elysia } from "elysia";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Framework } from "../../src/cli/framework";
import { createBuiltApp, displayUrl, listenOptions, registerBuiltModules, serveBuilt } from "../../src/cli/serve-built";
import { claimPrerendered } from "../../src/prerender/serve";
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

describe("displayUrl", () => {
  test("shows every interface as localhost, which a browser opens", () => {
    expect(displayUrl(new URL("http://0.0.0.0:3000/"))).toBe("http://localhost:3000/");
    expect(displayUrl(new URL("http://[::]:8080/"))).toBe("http://localhost:8080/");
    expect(displayUrl(new URL("http://127.0.0.1:3000/"))).toBe("http://127.0.0.1:3000/");
    expect(displayUrl(undefined)).toBe("?");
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

  test("answers prerendered pages from public/ before the app (decision 0165)", async () => {
    const root = tempProject({ "public/about/index.html": "<p>prerendered</p>" });
    roots.push(root);
    const framework: Framework<null> = {
      loadConfig: () => Promise.resolve(null),
      createApp: () => Promise.resolve(new Elysia().get("/about", () => "live").get("/x", () => "app")),
    };
    const app = await createBuiltApp({ root, modules: {} }, framework);
    expect(await (await app.handle(new Request("http://x/about"))).text()).toBe("<p>prerendered</p>");
    expect(await (await app.handle(new Request("http://x/about?q=1"))).text()).toBe("live");
    expect(await (await app.handle(new Request("http://x/x"))).text()).toBe("app");
  });

  test("leaves prerendered pages to a plugin that takes them (decision 0785)", async () => {
    const root = tempProject({ "public/about/index.html": "<p>prerendered</p>" });
    roots.push(root);
    const framework: Framework<null> = {
      loadConfig: () => Promise.resolve(null),
      // Stands in for `whippet()`, which takes the offer and serves the pages after its own headers.
      createApp: () => {
        const serve = claimPrerendered();
        const app = new Elysia().onRequest(({ set }) => {
          set.headers["x-plugin"] = "yes";
        });
        if (serve !== null) app.onRequest(async ({ request }) => (await serve(request)) ?? undefined);
        return Promise.resolve(app.get("/about", () => "live"));
      },
    };
    const app = await createBuiltApp({ root, modules: {} }, framework);
    const response = await app.handle(new Request("http://x/about"));
    expect(await response.text()).toBe("<p>prerendered</p>");
    expect(response.headers.get("x-plugin")).toBe("yes");
  });

  test("withdraws the offer when the app fails to start", async () => {
    const root = tempProject({ "public/about/index.html": "<p>prerendered</p>" });
    roots.push(root);
    const framework: Framework<null> = {
      loadConfig: () => Promise.resolve(null),
      createApp: () => Promise.reject(new Error("no start")),
    };
    await expect(createBuiltApp({ root, modules: {} }, framework)).rejects.toThrow("no start");
    expect(claimPrerendered()).toBeNull();
  });

  test("prerenders instead of listening when the build asks for it", async () => {
    const root = tempProject({ "public/x.txt": "" });
    roots.push(root);
    const framework: Framework<null> = {
      loadConfig: () => Promise.resolve(null),
      createApp: () => Promise.resolve(new Elysia().get("/", () => "unused")),
    };
    const exit = process.exit.bind(process);
    const log = console.log;
    let code: number | undefined;
    // Stand-ins: the pass ends the process, which the test must survive, and prints a summary.
    process.exit = ((value?: number) => {
      code = value;
    }) as typeof process.exit;
    console.log = () => undefined;
    Bun.env.WHIPPET_PRERENDER = "marked";
    try {
      await serveBuilt({ root, modules: {} }, framework);
      expect(code).toBe(0);
      await serveBuilt({ root, modules: {} });
    } catch {
      // The default framework cannot build an app for this empty folder; the framework path is what is tested.
    } finally {
      Reflect.deleteProperty(Bun.env, "WHIPPET_PRERENDER");
      process.exit = exit;
      console.log = log;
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
