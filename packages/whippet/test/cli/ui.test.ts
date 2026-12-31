/**
 * `whippet ui` (decisions 0662 and 0663): the registry format and its limits, `init`, `add` and `list`, the built-in
 * registry's consistency, and a project made by `ui init` and `ui add --all` that `whippet check` accepts.
 */
import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { main } from "../../src/cli";
import { addComponents, planFiles } from "../../src/cli/ui/add";
import { DEFAULT_UI_CONFIG, readUiConfig, uiConfigText } from "../../src/cli/ui/config";
import { addTheme, enableOptions, stylesheet, tailwindInput, themeBlock } from "../../src/cli/ui/init";
import {
  BUILT_IN_DIR,
  LIMITS,
  builtInRegistry,
  isItemName,
  itemUrl,
  parseItem,
  remoteRegistry,
  resolveItems,
  targetProblem,
  type Fetcher,
  type RegistrySource,
} from "../../src/cli/ui/registry";
import { runUiCommand } from "../../src/cli/ui/run";
import { BASE_COLORS, isBaseColor, themeCss } from "../../src/ui/shadcn/themes";

const PACKAGE = join(import.meta.dir, "..", "..");
const scratch = mkdtempSync(join(import.meta.dir, ".tmp-ui-"));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

let count = 0;
function project(files: Readonly<Record<string, string>> = {}): string {
  count += 1;
  const root = join(scratch, `p${String(count)}`);
  mkdirSync(root, { recursive: true });
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

function io(cwd: string) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    out,
    err,
    io: { cwd, stdout: (text: string) => void out.push(text), stderr: (text: string) => void err.push(text) },
  };
}

const CONFIG = 'import { defineConfig } from "whippet-lang/config";\n\nexport default defineConfig({ secret: "s" });\n';

/** A fake registry server answering from a table of paths. */
function fakeFetch(routes: Readonly<Record<string, unknown>>): { fetch: Fetcher; asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    fetch: (url) => {
      asked.push(url);
      const body = routes[new URL(url).pathname];
      if (body === undefined) return Promise.resolve(new Response("missing", { status: 404 }));
      if (body instanceof Response) return Promise.resolve(body);
      return Promise.resolve(new Response(typeof body === "string" ? body : JSON.stringify(body)));
    },
  };
}

const ITEM = {
  name: "fancy",
  type: "registry:ui",
  description: "A fancy box",
  registryDependencies: ["plain"],
  files: [{ path: "Fancy.whip", type: "registry:ui", target: "@ui/Fancy.whip", content: "div.fancy\n" }],
};
const PLAIN = { name: "plain", files: [{ path: "ui/Plain.whip", content: "p plain\n" }] };

describe("themes", () => {
  test("every preset has the same variables, light and dark", () => {
    const keys = Object.keys(BASE_COLORS.neutral.light);
    for (const preset of Object.values(BASE_COLORS)) {
      expect(Object.keys(preset.light)).toEqual(keys);
      expect(Object.keys(preset.dark)).toEqual(keys.filter((key) => key !== "radius"));
    }
    expect(isBaseColor("zinc")).toBe(true);
    expect(isBaseColor("toString")).toBe(false);
    const css = themeCss("slate");
    expect(css).toStartWith(":root {\n  --radius: 0.625rem;\n  --background:");
    expect(css).toContain(".dark {\n  --background:");
  });
});

describe("registry format", () => {
  test("names and targets", () => {
    expect(isItemName("alert-dialog")).toBe(true);
    expect(isItemName("Alert")).toBe(false);
    expect(isItemName("a".repeat(65))).toBe(false);
    expect(targetProblem("@ui/Button.whip")).toBeNull();
    expect(targetProblem("forms/Field.ts")).toBeNull();
    for (const bad of [
      "../x.whip",
      "@ui/../x.whip",
      "/etc/x.whip",
      "C:/x.whip",
      "a\\b.whip",
      "@ui/",
      "a//b.whip",
      "./a.whip",
    ]) {
      expect(targetProblem(bad)).not.toBeNull();
    }
    expect(targetProblem("@ui/run.sh")).toContain(".whip, .ts, .css, .md or .json");
  });

  test("parseItem checks the shape and fills defaults", () => {
    const plain = parseItem(PLAIN, "plain");
    expect(plain).toMatchObject({ name: "plain", type: "registry:ui", registryDependencies: [], dependencies: [] });
    expect(typeof plain === "object" && plain.files[0]?.target).toBe("@ui/Plain.whip");
    expect(parseItem({ ...ITEM, title: "Fancy" }, "fancy")).toMatchObject({ title: "Fancy" });
    expect(parseItem([], "x")).toContain("not an object");
    expect(parseItem(ITEM, "other")).toContain('asked for "other"');
    expect(parseItem({ name: "x", files: [1] }, "x")).toContain("not an object");
    expect(parseItem({ name: "x", files: [{ path: "a.whip" }] }, "x")).toContain("has no content");
    expect(
      parseItem({ name: "x", files: [{ path: "a.whip", content: "x".repeat(LIMITS.maxFile + 1) }] }, "x"),
    ).toContain("256 kB");
    expect(parseItem({ name: "x", files: Array.from({ length: 51 }, () => ({})) }, "x")).toContain("more than 50");
    expect(parseItem({ name: "x", files: [{ path: "a", target: "../a.whip", content: "" }] }, "x")).toContain("inside");
    expect(parseItem({ name: "x", registryDependencies: ["https://evil.example/x.json"] }, "x")).toContain(
      "not followed",
    );
  });

  test("item URLs follow shadcn/ui's two forms", () => {
    expect(itemUrl("https://example.com/r/", "button")).toBe("https://example.com/r/button.json");
    expect(itemUrl("https://example.com/r/{name}.json", "registry")).toBe("https://example.com/r/registry.json");
  });

  test("remote registries need https and stay within their limits", async () => {
    expect(remoteRegistry("http://example.com/r")).toContain("https:");
    expect(remoteRegistry("not a url")).toContain("needs a URL");
    expect(typeof remoteRegistry("http://localhost:1/r", { allowLocal: true })).toBe("object");
    const server = fakeFetch({
      "/r/registry.json": { items: [ITEM, PLAIN, { name: "Bad Name" }, 3] },
      "/r/fancy.json": ITEM,
      "/r/plain.json": PLAIN,
      "/r/big.json": new Response("x", { headers: { "content-length": String(LIMITS.maxResponse + 1) } }),
      "/r/huge.json": new Response("x".repeat(LIMITS.maxResponse + 10)),
      "/r/text.json": "<html>",
      "/r/fail.json": new Response("no", { status: 500 }),
    });
    const source = remoteRegistry("https://example.com/r", { fetch: server.fetch });
    if (typeof source === "string") throw new Error(source);
    expect((await source.list()).map((entry) => entry.name)).toEqual(["fancy", "plain"]);
    expect((await source.list())[0]?.targets).toEqual(["@ui/Fancy.whip"]);
    expect(await source.item("nope")).toBeNull();
    expect((await resolveItems(source, ["fancy"])).map((item) => item.name)).toEqual(["plain", "fancy"]);
    await expect(source.item("big")).rejects.toThrow("larger than 1 MB");
    await expect(source.item("huge")).rejects.toThrow("larger than 1 MB");
    await expect(source.item("text")).rejects.toThrow("not JSON");
    await expect(source.item("fail")).rejects.toThrow("answered 500");
    const empty = remoteRegistry("https://example.com/none", { fetch: fakeFetch({}).fetch });
    if (typeof empty === "string") throw new Error(empty);
    await expect(empty.list()).rejects.toThrow("no registry.json");
    const noItems = remoteRegistry("https://example.com/r", { fetch: fakeFetch({ "/r/registry.json": {} }).fetch });
    if (typeof noItems === "string") throw new Error(noItems);
    await expect(noItems.list()).rejects.toThrow("no items");
    const wrong = remoteRegistry("https://example.com/r", { fetch: fakeFetch({ "/r/x.json": { name: "y" } }).fetch });
    if (typeof wrong === "string") throw new Error(wrong);
    await expect(wrong.item("x")).rejects.toThrow('asked for "x"');
  });

  test("resolveItems reports unknown names, missing dependencies and cycles once", async () => {
    const items: Record<string, unknown> = {
      a: { name: "a", registryDependencies: ["b"] },
      b: { name: "b", registryDependencies: ["a"] },
      c: { name: "c", registryDependencies: ["gone"] },
    };
    const source: RegistrySource = {
      label: "test",
      remote: false,
      list: () => Promise.resolve([]),
      item: (name) => {
        const item = items[name];
        if (item === undefined) return Promise.resolve(null);
        const parsed = parseItem(item, name);
        return typeof parsed === "string" ? Promise.reject(new Error(parsed)) : Promise.resolve(parsed);
      },
    };
    expect((await resolveItems(source, ["a", "a"])).map((item) => item.name)).toEqual(["b", "a"]);
    await expect(resolveItems(source, ["zzz"])).rejects.toThrow('has no "zzz"');
    await expect(resolveItems(source, ["c"])).rejects.toThrow('"c" needs "gone"');
    await expect(resolveItems(source, ["Not-A-Name"])).rejects.toThrow("not a component name");
  });
});

describe("the built-in registry", () => {
  const LIBRARY = new Set(["themes.ts", "theme.css", "kit.css", "LICENSE.md", "registry.json"]);

  test("every component file belongs to one item, and every import is a dependency", async () => {
    const source = builtInRegistry();
    const entries = await source.list();
    const owners = new Map<string, string>();
    for (const entry of entries) {
      const item = await source.item(entry.name);
      for (const file of item?.files ?? []) {
        expect(owners.has(file.path)).toBe(false);
        owners.set(file.path, entry.name);
      }
    }
    const files = readdirSync(BUILT_IN_DIR).filter((name) => !LIBRARY.has(name));
    expect(files.filter((name) => !owners.has(name))).toEqual([]);
    for (const entry of entries) {
      const closure = new Set((await resolveItems(source, [entry.name])).map((item) => item.name));
      const item = await source.item(entry.name);
      for (const file of item?.files ?? []) {
        for (const match of file.content.matchAll(/from "\.\/([^"]+)"|^@import "\.\/([^"]+)"/gm)) {
          const target = match[1] ?? match[2] ?? "";
          const path = /\.[a-z]+$/.test(target) ? target : `${target}.ts`;
          expect([file.path, path, closure.has(owners.get(path) ?? "")]).toEqual([file.path, path, true]);
        }
      }
    }
    expect(await source.item("nope")).toBeNull();
  });

  test("a broken built-in registry says so", async () => {
    const dir = project({
      "registry.json": JSON.stringify({ items: [{ name: "x", files: [{ path: "X.whip", target: "../X.whip" }] }] }),
      "X.whip": "p\n",
    });
    await expect(builtInRegistry(dir).item("x")).rejects.toThrow("built-in registry is broken");
    await expect(builtInRegistry(project({ "registry.json": "{}" })).list()).resolves.toEqual([]);
  });
});

describe("whippet ui init", () => {
  test("stylesheet pieces", () => {
    expect(stylesheet("zinc")).toStartWith('@import "tailwindcss";\n@import "whippet-lang/ui/shadcn/theme.css";');
    expect(themeBlock("stone")).toContain("@custom-variant dark");
    expect(addTheme('@import "whippet-lang/ui/shadcn/theme.css";', "neutral")).toBeNull();
    expect(addTheme("body {}", "neutral")).toContain("no @import");
    const added = addTheme('@import "tailwindcss" source("./");\n\nbody { margin: 0 }', "neutral");
    if (typeof added !== "object" || added === null) throw new Error(added ?? "present");
    expect(added.text).toStartWith('@import "tailwindcss" source("./");\n@import "whippet-lang/ui/shadcn/theme.css";');
    expect(added.text).toContain("body { margin: 0 }\n\n/* The color mode");
    const noNewline = addTheme('@import "tailwindcss";', "neutral");
    expect(typeof noNewline === "object" ? noNewline?.text : noNewline).toStartWith('@import "tailwindcss";\n@import');
  });

  test("config edits", () => {
    expect(tailwindInput('tailwind: { input: "./app/x.css" }')).toBe("./app/x.css");
    expect(tailwindInput("tailwind: true")).toBe(true);
    expect(tailwindInput("secret")).toBeNull();
    const fresh = enableOptions(CONFIG, "app/tailwind.css");
    expect(fresh).toEqual({
      text: CONFIG.replace(
        "defineConfig({",
        'defineConfig({\n  tailwind: { input: "app/tailwind.css" },\n  colorMode: true,',
      ),
      changes: ['tailwind: { input: "app/tailwind.css" }', "colorMode: true"],
    });
    const on = enableOptions("defineConfig({ tailwind: true, colorMode: true })", "app/t.css");
    expect(on).toEqual({
      text: 'defineConfig({ tailwind: { input: "app/t.css" }, colorMode: true })',
      changes: ['tailwind: { input: "app/t.css" }'],
    });
    expect(enableOptions("defineConfig({ tailwind: { input: 'a.css' }, colorMode: true })", "a.css")).toEqual({
      text: "defineConfig({ tailwind: { input: 'a.css' }, colorMode: true })",
      changes: [],
    });
    expect(enableOptions("defineConfig({ tailwind: useTw })", "a.css")).toEqual({
      manual: ['tailwind: { input: "a.css" }'],
    });
    expect(enableOptions("const config = {}; export default config;", "a.css")).toEqual({
      manual: ['tailwind: { input: "a.css" },', "colorMode: true,"],
    });
  });

  test("sets a project up, and a second run changes nothing", async () => {
    const root = project({ "whippet.config.ts": CONFIG, "package.json": '{"devDependencies":{"tailwindcss":"4"}}' });
    const first = io(root);
    expect(await main(["ui", "init", "--base-color", "zinc"], first.io)).toBe(0);
    expect(first.err).toEqual([]);
    expect(first.out).toContain('whippet ui: whippet.config.ts: set tailwind: { input: "app/tailwind.css" }');
    expect(first.out).toContain("whippet ui: created app/tailwind.css with the zinc theme");
    expect(first.out).toContain("whippet ui: Tailwind needs: bun add -d @tailwindcss/postcss postcss");
    expect(readFileSync(join(root, "app/tailwind.css"), "utf8")).toBe(stylesheet("zinc"));
    expect(readUiConfig(root)).toEqual({ ...DEFAULT_UI_CONFIG, baseColor: "zinc" });
    const again = io(root);
    expect(await runUiCommand(["init"], again.io)).toBe(0);
    expect(again.out).toContain("whippet ui: app/tailwind.css already has the theme");
    expect(again.out).toContain("whippet ui: whippet-ui.json exists; kept it (--force replaces it)");
    const forced = io(root);
    expect(await runUiCommand(["init", "--force", "--base-color", "slate"], forced.io)).toBe(0);
    expect(forced.out).toContain("whippet ui: replaced whippet-ui.json");
  });

  test("adds to an existing input and reports what it cannot change", async () => {
    const root = project({
      "whippet.config.ts": 'export default defineConfig({ tailwind: { input: "app/styles.css" }, colorMode: true });\n',
      "app/styles.css": '@import "tailwindcss";\n',
    });
    const run = io(root);
    expect(await runUiCommand(["init"], run.io)).toBe(0);
    expect(run.out).toContain("whippet ui: added the neutral theme to app/styles.css");
    expect(readUiConfig(root).css).toBe("app/styles.css");
    const bare = project({ "app/tailwind.css": "body {}\n", "whippet-ui.json": "{" });
    const broken = io(bare);
    expect(await runUiCommand(["init"], broken.io)).toBe(1);
    expect(broken.err.join("")).toContain("not valid JSON");
    rmSync(join(bare, "whippet-ui.json"));
    const manual = io(bare);
    expect(await runUiCommand(["init"], manual.io)).toBe(1);
    expect(manual.err.join("\n")).toContain("no whippet.config.ts");
    expect(manual.err.join("\n")).toContain("no @import");
    const odd = project({ "whippet.config.ts": "export default { secret: 1 };\n" });
    const oddRun = io(odd);
    expect(await runUiCommand(["init"], oddRun.io)).toBe(1);
    expect(oddRun.err.join("")).toContain("add to defineConfig");
  });

  test("whippet-ui.json keeps safe paths only", () => {
    const root = project({
      "whippet-ui.json": JSON.stringify({
        tailwind: { css: "../outside.css", baseColor: "pink" },
        aliases: { ui: "./app/ui" },
        registry: "https://example.com/r",
      }),
    });
    expect(readUiConfig(root)).toEqual({ ...DEFAULT_UI_CONFIG, ui: "app/ui", registry: "https://example.com/r" });
    expect(JSON.parse(uiConfigText({ ...DEFAULT_UI_CONFIG, registry: "https://x.dev/r" }))).toMatchObject({
      rsc: false,
      aliases: { utils: "whippet-lang/ui", components: "app/components", ui: "app/components/ui" },
      registry: "https://x.dev/r",
    });
  });
});

describe("whippet ui add and list", () => {
  test("copies a component with what it needs, the licence once, and nothing twice", async () => {
    const root = project();
    const run = io(root);
    expect(await runUiCommand(["add", "pagination"], run.io)).toBe(0);
    expect(run.out[0]).toBe(
      "whippet ui: 3 components from the built-in registry (with button, lucide-icon, which they need):",
    );
    for (const file of [
      "Pagination.whip",
      "PaginationLink.whip",
      "Button.whip",
      "button-variants.ts",
      "LucideIcon.whip",
      "LICENSE.md",
    ]) {
      expect(existsSync(join(root, "app/components/ui", file))).toBe(true);
    }
    const again = io(root);
    expect(await runUiCommand(["add", "button"], again.io)).toBe(0);
    expect(again.out).toContain("  app/components/ui/Button.whip (unchanged)");
    expect(again.out.some((line) => line.includes("created"))).toBe(false);
    const listed = io(root);
    expect(await runUiCommand(["list"], listed.io)).toBe(0);
    expect(listed.out.find((line) => line.startsWith("button "))).toContain("(added)");
    expect(listed.out.find((line) => line.startsWith("dialog "))).not.toContain("(added)");
  });

  test("never replaces an edited file without --overwrite", async () => {
    const root = project({ "app/components/ui/Badge.whip": "span edited\n" });
    const run = io(root);
    expect(await runUiCommand(["add", "badge"], run.io)).toBe(1);
    expect(run.out).toContain("  app/components/ui/Badge.whip (exists, different)");
    expect(run.err.join("")).toContain("Nothing was written; pass --overwrite");
    expect(existsSync(join(root, "app/components/ui/badge-variants.ts"))).toBe(false);
    const forced = io(root);
    expect(await runUiCommand(["add", "badge", "--overwrite"], forced.io)).toBe(0);
    expect(forced.out).toContain("whippet ui: replaced app/components/ui/Badge.whip");
  });

  test("files from a remote registry are shown, then written with --yes", async () => {
    const server = fakeFetch({
      "/r/registry.json": { items: [ITEM, PLAIN] },
      "/r/fancy.json": { ...ITEM, dependencies: ["dayjs"] },
      "/r/plain.json": PLAIN,
    });
    const source = remoteRegistry("https://example.com/r", { fetch: server.fetch });
    if (typeof source === "string") throw new Error(source);
    const root = project();
    const shown = io(root);
    expect(await runUiCommand(["add", "fancy"], shown.io, { source })).toBe(1);
    expect(shown.out).toContain("  app/components/ui/Fancy.whip");
    expect(shown.err.join("")).toContain("run again with --yes");
    expect(existsSync(join(root, "app/components/ui/Fancy.whip"))).toBe(false);
    const written = io(root);
    expect(await runUiCommand(["add", "--all", "--yes"], written.io, { source })).toBe(0);
    expect(readFileSync(join(root, "app/components/ui/Plain.whip"), "utf8")).toBe("p plain\n");
    expect(written.out).toContain("whippet ui: these components use npm packages: bun add dayjs");
    expect(existsSync(join(root, "app/components/ui/LICENSE.md"))).toBe(false);
  });

  test("two items writing one path differently is refused", () => {
    const one = parseItem({ name: "one", files: [{ path: "A.whip", content: "a" }] }, "one");
    const two = parseItem({ name: "two", files: [{ path: "A.whip", content: "b" }] }, "two");
    if (typeof one === "string" || typeof two === "string") throw new Error("parse");
    expect(() => planFiles(project(), "app/components/ui", [one, two])).toThrow("both write");
    const bad = { ...one, files: [{ path: "x", type: "registry:ui", target: "../x.whip", content: "" }] };
    expect(() => planFiles(project(), "ui", [bad])).toThrow("inside");
    expect(addComponents).toBeFunction();
  });

  test("usage errors and messages", async () => {
    const root = project();
    const cases: [string[], number, string][] = [
      [[], 2, ""],
      [["help"], 0, ""],
      [["add"], 2, "name the components"],
      [["add", "--registry"], 2, "--registry needs a value"],
      [["add", "-x"], 2, "unknown option -x"],
      [["add", "x", "--registry", "http://example.com"], 2, "https:"],
      [["add", "nonexistent"], 1, 'has no "nonexistent"'],
      [["init", "button"], 2, "init takes no names"],
      [["init", "--base-color", "pink"], 2, 'unknown base color "pink"'],
      [["init", "--root", "missing-folder"], 2, "does not exist"],
      [["frobnicate"], 2, 'unknown command "frobnicate"'],
    ];
    for (const [args, code, message] of cases) {
      const run = io(root);
      expect([args, await runUiCommand(args, run.io)]).toEqual([args, code]);
      if (message !== "") expect(run.err.join("")).toContain(message);
    }
    const usage = io(root);
    expect(await main(["help"], usage.io)).toBe(0);
    expect(usage.out.join("")).toContain("ui init | add <names...> | list");
  });
});

describe("a project made with ui init and ui add --all", () => {
  test("passes whippet check", async () => {
    const root = join(scratch, "app");
    const minimal = join(PACKAGE, "..", "create-whippet", "templates", "minimal");
    mkdirSync(join(root, "app", "pages"), { recursive: true });
    writeFileSync(join(root, "tsconfig.json"), readFileSync(join(minimal, "tsconfig.json"), "utf8"));
    writeFileSync(join(root, "whippet.config.ts"), CONFIG);
    const init = io(root);
    expect(await runUiCommand(["init"], init.io)).toBe(0);
    const add = io(root);
    expect(await runUiCommand(["add", "--all"], add.io)).toBe(0);
    writeFileSync(
      join(root, "app", "pages", "index.whip"),
      `@import Button from "../components/ui/Button.whip"
@import Card from "../components/ui/Card.whip"
@import CardContent from "../components/ui/CardContent.whip"
@import CardHeader from "../components/ui/CardHeader.whip"
@import CardTitle from "../components/ui/CardTitle.whip"
@import Dialog from "../components/ui/Dialog.whip"
@import DialogTrigger from "../components/ui/DialogTrigger.whip"

Card(class="max-w-sm")
  CardHeader
    CardTitle(level={2}) Welcome
  CardContent
    Button(variant="outline" size="sm" aria-label="Say hello") Hello
    DialogTrigger(for="hi") Open
Dialog(id="hi" title="Hi")
  p Hello.
`,
    );
    const child = Bun.spawn([process.execPath, join(PACKAGE, "src", "cli.ts"), "check"], {
      cwd: root,
      env: { ...process.env, NO_COLOR: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const [out, err, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    expect(out + err).toContain("no problems");
    expect(code).toBe(0);
  }, 120_000);
});
