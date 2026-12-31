// The Vite plugin's hooks called directly (decisions 0470 to 0473), with small stand-ins for Vite's plugin context.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { Plugin } from "vite";
import { browserScripts } from "../../src/cli/browser-scripts";
import { bunScripts } from "../../src/client/scripts";
import { devPageSource, pageModules } from "../../src/vite/dev";
import { usesViteDev, viteClient, viteRuntime, VITE_DEV_ENV } from "../../src/vite/dev-tags";
import { viteConfigFile } from "../../src/vite/option";
import { CLIENT_MODULE, clientEntrySource, overlayPage, viteCompileError, whippetPlugin } from "../../src/vite";
import type { ClientAsset } from "../../src/client/bundle";
import type { RuntimeAsset } from "../../src/client/asset";

const fixtures = join(import.meta.dir, "fixtures", "app");
const posix = (path: string) => path.replaceAll("\\", "/");

/** The function of a hook given as a function or as `{ filter, handler }`. */
function handlerOf(hook: unknown): (...args: unknown[]) => unknown {
  const fn: unknown = typeof hook === "function" ? hook : Reflect.get(Object(hook), "handler");
  if (typeof fn !== "function") throw new Error("not a hook");
  return (...args) => {
    const result: unknown = Reflect.apply(fn, context, args);
    return result;
  };
}

interface Sent {
  type: string;
}
const sent: Sent[] = [];
const invalidated: unknown[] = [];
const environment = {
  name: "client",
  mode: "dev",
  config: { consumer: "client" },
  hot: { send: (payload: Sent) => sent.push(payload) },
  moduleGraph: {
    getModuleById: () => undefined,
    invalidateModule: (module: unknown) => invalidated.push(module),
  },
};
const warnings: string[] = [];
const context = {
  environment,
  resolve: (source: string, importer: string) => Promise.resolve({ id: posix(resolve(importer, "..", source)) }),
  error: (error: unknown) => {
    throw error;
  },
  warn: (text: string) => warnings.push(text),
  addWatchFile: () => undefined,
};

function setup(options: Parameters<typeof whippetPlugin>[0] = {}): Plugin {
  const plugin = whippetPlugin(options);
  handlerOf(plugin.configResolved)({ root: fixtures, command: "serve" });
  return plugin;
}

describe("config", () => {
  test("leaves every Whippet entry point to Bun on the server", () => {
    const config = handlerOf(whippetPlugin().config)() as { ssr: { external: string[] } };
    expect(config.ssr.external).toContain("whippet-lang/runtime");
    expect(config.ssr.external).toContain("whippet-lang");
  });
});

describe("resolveId", () => {
  const plugin = setup();
  const resolveId = handlerOf(plugin.resolveId);

  test("names the client entry and the animator", async () => {
    expect(await resolveId(CLIENT_MODULE, undefined)).toBe("\0whippet-client.js");
    expect(String(await resolveId("whippet:animate", undefined))).toMatch(/animate[\\/]index\.ts$/);
  });

  test("turns a template's stylesheet import into a stylesheet module", async () => {
    const id = await resolveId("./counter.css", posix(join(fixtures, "components", "Counter.whip")));
    expect(id).toBe(`\0whippet-stylesheet:${posix(join(fixtures, "components", "counter.css"))}.js`);
  });

  test("leaves stylesheets imported from other modules to Vite", async () => {
    expect(await resolveId("./main.css", posix(join(fixtures, "entry.ts")))).toBeNull();
  });

  test("externalizes Whippet only in a server build", async () => {
    expect(await resolveId("whippet-lang/runtime", "/x/a.whip")).toBeNull();
    environment.config.consumer = "server";
    environment.mode = "build";
    try {
      expect(await resolveId("whippet-lang/runtime", "/x/a.whip")).toEqual({
        id: "whippet-lang/runtime",
        external: true,
      });
    } finally {
      environment.config.consumer = "client";
      environment.mode = "dev";
    }
  });
});

describe("load", () => {
  const plugin = setup();
  const broken = join(fixtures, "Broken.whip");
  // Written here, not kept as a fixture, so linting the repository never meets a template that does not compile.
  beforeAll(() => writeFile(broken, "@props\n  name: string\n\np {name\n"));
  afterAll(() => rm(broken, { force: true }));
  const load = handlerOf(plugin.load);

  test("compiles a template to JavaScript", async () => {
    const result = (await load(posix(join(fixtures, "Page.whip")))) as { code: string };
    expect(result.code).toContain('from "whippet-lang/runtime"');
    expect(result.code).not.toContain("$Props =");
  });

  test("compiles Markdown", async () => {
    const result = (await load(posix(join(fixtures, "intro.md")))) as { code: string };
    expect(result.code).toContain("<strong>Markdown</strong>");
  });

  test("gives a template's client module, or null without client code", async () => {
    const counter = (await load(`${posix(join(fixtures, "components", "Counter.whip"))}?whippet-client`)) as {
      code: string;
    };
    expect(counter.code).toContain("export default");
    const page = (await load(`${posix(join(fixtures, "Page.whip"))}?import&whippet-client`)) as { code: string };
    expect(page.code).toBe("export default null;\n");
  });

  test("compiles an imported stylesheet into a stylesheet module", async () => {
    const id = `\0whippet-stylesheet:${posix(join(fixtures, "components", "counter.css"))}.js`;
    const code = String(await load(id));
    expect(code).toContain('stylesheet("components/counter.css"');
  });

  test("raises a compile error with the code frame", async () => {
    const error: unknown = await Promise.resolve(load(posix(join(fixtures, "Broken.whip")))).then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toMatchObject({ plugin: "whippet", loc: { line: 4, column: 2 } });
    expect(String(Reflect.get(Object(error), "frame"))).toContain("WHIP1004");
  });

  test("the client entry registers templates under ids relative to the Whippet root", async () => {
    const code = String(await load("\0whippet-client.js"));
    expect(code).toContain("import.meta.glob");
    expect(code).toContain('"/**/*.whip"');
  });

  test("leaves other modules alone", async () => {
    expect(await load("/x/other.ts")).toBeNull();
  });
});

describe("hotUpdate", () => {
  test("reloads the page when a template changes", () => {
    sent.length = 0;
    const hotUpdate = handlerOf(setup().hotUpdate);
    const result = hotUpdate({ file: join(fixtures, "Page.whip"), modules: [{ id: "page" }], timestamp: 1 });
    expect(result).toEqual([]);
    expect(sent).toEqual([{ type: "full-reload" }]);
    expect(invalidated).toContainEqual({ id: "page" });
  });

  test("leaves the reload to whippet dev when asked", () => {
    sent.length = 0;
    const hotUpdate = handlerOf(setup({ reload: false }).hotUpdate);
    expect(hotUpdate({ file: join(fixtures, "Page.whip"), modules: [], timestamp: 1 })).toEqual([]);
    expect(sent).toEqual([]);
  });

  test("ignores other files", () => {
    const hotUpdate = handlerOf(setup().hotUpdate);
    expect(hotUpdate({ file: join(fixtures, "entry.ts"), modules: [], timestamp: 1 })).toBeUndefined();
  });

  test("lets the server environment invalidate without a reload message", () => {
    sent.length = 0;
    environment.name = "ssr";
    try {
      const hotUpdate = handlerOf(setup().hotUpdate);
      const result = hotUpdate({ file: join(fixtures, "Page.whip"), modules: [{ id: "ssr" }], timestamp: 1 });
      expect(result).toEqual([{ id: "ssr" }]);
      expect(sent).toEqual([]);
    } finally {
      environment.name = "client";
    }
  });
});

describe("errors", () => {
  test("no error, no Vite error", () => {
    expect(viteCompileError("/a.whip", "a.whip", "p Hi\n", [])).toBeNull();
  });

  test("the overlay page shows the error and escapes it", () => {
    const html = overlayPage(Object.assign(new Error("</script><b>"), { frame: "x" }));
    expect(html).toContain("ErrorOverlay");
    expect(html).toContain("&#60;/script&#62;");
    expect(html).not.toContain("</script><b>");
    expect(overlayPage("plain", "/base/")).toContain('src="/base/@vite/client"');
  });
});

describe("client entry", () => {
  test("prefixes ids when the Whippet root is above Vite's root", () => {
    expect(clientEntrySource(["/**/*.whip"], "web/")).toContain('"web/" + path.slice(1)');
  });
});

describe("the vite option", () => {
  test("names the Vite config file, or lets Vite find one", () => {
    expect(viteConfigFile(undefined)).toBeNull();
    expect(viteConfigFile(false)).toBeNull();
    expect(viteConfigFile(true)).toBeUndefined();
    expect(viteConfigFile({})).toBeUndefined();
    expect(viteConfigFile({ config: "vite.client.ts" })).toBe("vite.client.ts");
    expect(() => viteConfigFile("yes")).toThrow("whippet: vite: expected true, false or { config: string }");
    expect(() => viteConfigFile({ config: "" })).toThrow("whippet: vite:");
  });

  test("picks the bundler of a build", async () => {
    expect(await browserScripts(fixtures, undefined)).toBe(bunScripts);
    expect(await browserScripts(fixtures, true)).not.toBe(bunScripts);
  });

  test("links scripts from Vite only under whippet dev, in development", () => {
    const before = Bun.env[VITE_DEV_ENV];
    Bun.env[VITE_DEV_ENV] = "1";
    try {
      expect(usesViteDev(true, false)).toBe(true);
      expect(usesViteDev(true, true)).toBe(false);
      expect(usesViteDev(undefined, false)).toBe(false);
    } finally {
      if (before === undefined) Reflect.deleteProperty(Bun.env, VITE_DEV_ENV);
      else Bun.env[VITE_DEV_ENV] = before;
    }
    expect(usesViteDev(true, false)).toBe(before === "1");
  });
});

describe("dev tags", () => {
  const runtime: RuntimeAsset = {
    script: () => Promise.resolve("bun"),
    stylesheet: () => "css",
    url: () => Promise.resolve("/_whippet/runtime/0.js"),
    serve: () => Promise.resolve(null),
  };
  const client: ClientAsset = { script: () => Promise.resolve("bun"), serve: () => Promise.resolve(null) };

  test("the runtime comes from Vite", async () => {
    const vite = viteRuntime(runtime, "/_whippet");
    expect(await vite.url()).toBe("/_whippet/runtime/vite.js");
    expect(await vite.script()).toContain('src="/_whippet/vite/@vite/client"');
    expect(vite.stylesheet()).toBe("css");
  });

  test("a page links one module naming its components' templates", async () => {
    const component = { id: "app/Cart", styles: { uses: () => [] } };
    const sources = new Map([["app/Cart", { id: "app/Cart", file: join("/repo", "app", "Cart.whip"), code: "" }]]);
    const vite = viteClient(client, "/_whippet", resolve("/repo"), sources);
    expect(await vite.script([component])).toContain("/_whippet/vite/client/page.js?m=app%2FCart%3Dapp%2FCart.whip");
    expect(await vite.script([{ id: "app/Other" }])).toBe("");
  });

  test("the page module imports the client modules and registers them with the runtime by URL", () => {
    const code = devPageSource([["app/Cart", "/repo/app/Cart.whip"]], "/_whippet");
    expect(code).toContain('import m0 from "/repo/app/Cart.whip?whippet-client";');
    expect(code).toContain('new URL("/_whippet/runtime/vite.js", location.href)');
    expect(code).toContain('register({ "app/Cart": m0 });');
  });

  test("the page module names only templates inside the project", () => {
    const query = new URLSearchParams([
      ["m", "a=components/Counter.whip"],
      ["m", "b=../secret.whip"],
      ["m", "c=entry.ts"],
      ["m", "d=missing.whip"],
      ["m", "broken"],
    ]).toString();
    expect(pageModules(query, fixtures)).toEqual([["a", posix(join(fixtures, "components", "Counter.whip"))]]);
  });
});
