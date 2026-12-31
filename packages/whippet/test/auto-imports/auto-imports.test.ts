/**
 * Opt-in auto-imports (decisions 0445 to 0447): config checks, the table, free-name detection on the shadow,
 * injection with positions moved back, the manifest, the loader, `whippet check`'s shadows and the ESLint parser.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { parseForESLint } from "../../../eslint-plugin-whippet/src/parser/parse";
import { autoImportNames } from "../../../eslint-plugin-whippet/src/parser/auto-imports";
import {
  autoImportTable,
  checkAutoImports,
  clearRegisteredAutoImports,
  configAutoImports,
  freeNamesInShadow,
  injectAutoImports,
  MANIFEST_PATH,
  manifestRoot,
  projectAutoImports,
  readManifest,
  registerAutoImports,
  registeredAutoImports,
  resetProjectAutoImports,
  restoreDevComments,
  restoreDiagnostic,
  shadowImports,
  specifierFor,
  tableForFile,
  usedFreeNames,
  withRegistered,
  writeManifest,
} from "../../src/auto-imports";
import { whippetPlugin } from "../../src/bun";
import { createShadowStore, shadowPath } from "../../src/check/host";
import { compile } from "../../src/compiler/index";
import { writeFiles } from "../cli/helpers";

const posix = (path: string): string => path.replaceAll("\\", "/");

let root = "";
beforeAll(() => {
  // Inside the repository, so `whippet-lang/config` resolves for the config file.
  root = mkdtempSync(join(import.meta.dir, ".project-"));
  writeFiles(root, {
    "whippet.config.ts": [
      'import { defineConfig } from "whippet-lang/config";',
      "export default defineConfig({",
      '  secret: "auto-imports-test-secret-of-32-bytes!!",',
      '  autoImports: { components: ["app/components"], helpers: [{ from: "./app/format", names: ["shout"] }] },',
      "});",
      "",
    ].join("\n"),
    "app/components/Card.whip": "@props\n  title: string\n\np.card {title}\n",
    "app/components/forms/Field.whip": "p Field\n",
    "app/components/lower.whip": "p not a component name\n",
    "app/format.ts": "export const shout = (text: string): string => text.toUpperCase();\n",
    "app/pages/index.whip": 'h1 {shout("hi")}\nCard(title="Hello")\nField()\n',
  });
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

afterEach(() => {
  clearRegisteredAutoImports();
  resetProjectAutoImports();
});

describe("config", () => {
  test("accepts folders, prefixed folders and helpers", () => {
    expect(checkAutoImports(undefined)).toBeNull();
    const options = { components: ["app/components", { dir: "app/ui", prefix: "Ui" }], helpers: [] };
    expect(checkAutoImports(options)).toBe(options);
  });

  test("reports problems in the one config error format", () => {
    expect(() => checkAutoImports("app/components")).toThrow("whippet: autoImports: must be an object.");
    expect(() => checkAutoImports({ components: "app" })).toThrow("whippet: autoImports.components: must be a list");
    expect(() => checkAutoImports({ components: [{ dir: "x", prefix: "lower" }] })).toThrow("autoImports.components");
    expect(() => checkAutoImports({ helpers: {} })).toThrow("whippet: autoImports.helpers: must be a list");
    expect(() => checkAutoImports({ helpers: [{ names: ["a"] }] })).toThrow("autoImports.helpers[0].from");
    expect(() => checkAutoImports({ helpers: [{ from: "x", names: [] }] })).toThrow("autoImports.helpers[0].names");
    expect(() => checkAutoImports({ helpers: [{ from: "x", names: ["a-b"] }] })).toThrow('"a-b" is not a JavaScript');
  });
});

describe("table", () => {
  test("finds PascalCase components recursively and resolves helpers", () => {
    const table = autoImportTable(root, {
      components: ["app/components", { dir: "app/components/forms", prefix: "Form" }, "app/missing"],
      helpers: [
        { from: "./app/format", names: ["shout"] },
        { from: "whippet-lang/i18n", names: ["t"] },
      ],
    });
    expect([...table.keys()].sort()).toEqual(["Card", "Field", "FormField", "shout", "t"]);
    expect(posix(table.get("Card")?.from ?? "")).toEndWith("/app/components/Card.whip");
    expect(posix(table.get("shout")?.from ?? "")).toEndWith("/app/format");
    expect(table.get("t")).toEqual({ name: "t", kind: "helper", from: "whippet-lang/i18n" });
  });

  test("refuses one name from two places", () => {
    expect(() =>
      autoImportTable(root, { components: ["app/components"], helpers: [{ from: "x", names: ["Card"] }] }),
    ).toThrow("whippet: autoImports: Card comes from both");
  });

  test("modules register folders and helpers into the same registry", () => {
    expect(withRegistered(null)).toBeNull();
    const before = registeredAutoImports().version;
    registerAutoImports(join(root, "app/components"));
    registerAutoImports({ dir: join(root, "app/components/forms"), prefix: "Form" });
    registerAutoImports({ from: "pkg", names: ["helper"] });
    const registered = registeredAutoImports();
    expect(registered.version).toBe(before + 3);
    expect(registered.components).toHaveLength(2);
    const merged = withRegistered({ components: [] });
    expect(merged?.helpers).toEqual([{ from: "pkg", names: ["helper"] }]);
    expect([...autoImportTable(root, merged ?? {}).keys()]).toContain("FormField");
  });
});

describe("free names", () => {
  test("reads references from the shadow and skips declared names, members, keys and types", () => {
    const code = [
      'import Badge from "./Badge.whip";',
      "const { Local } = x;",
      "function f(Param = Card) { return Param; }",
      "$$props(Card, { title: shout(a), Modal: 1, [Dialog]: 2, Toast });",
      "obj.Banner; let typed: Tooltip;",
      "label: for (;;) break label;",
    ].join("\n");
    const candidates = new Set([
      "Badge",
      "Local",
      "Param",
      "Card",
      "shout",
      "Modal",
      "Dialog",
      "Toast",
      "Banner",
      "Tooltip",
      "label",
    ]);
    expect(freeNamesInShadow(code, candidates)).toEqual(["Card", "Dialog", "Toast", "shout"]);
    expect(freeNamesInShadow("this is not ( typescript", candidates)).toEqual([]);
    expect(freeNamesInShadow(code, new Set())).toEqual([]);
  });

  test("finds component calls and helper calls in a template, and only those", () => {
    const source = '@import Other from "./Other.whip"\n\np Card is a word here\nCard(title={shout(x)})\nOther()\n';
    expect(usedFreeNames(source, "a.whip", new Set(["Card", "shout", "Other", "Missing"]))).toEqual(["Card", "shout"]);
    expect(usedFreeNames("p Hi\n", "a.whip", new Set(["Card"]))).toEqual([]);
    expect(usedFreeNames("p Hi\n", "a.whip", new Set())).toEqual([]);
  });
});

describe("injection", () => {
  const file = (path: string) => join(root, path);

  test("prepends one import line per module, with relative specifiers", () => {
    const table = autoImportTable(root, {
      components: ["app/components"],
      helpers: [{ from: "./app/format", names: ["shout"] }],
    });
    const source = readFileSync(file("app/pages/index.whip"), "utf8");
    const injection = injectAutoImports(source, file("app/pages/index.whip"), "app/pages/index.whip", table);
    expect(injection?.names).toEqual(["Card", "Field", "shout"]);
    expect(injection?.source).toBe(
      '@import Card from "../components/Card.whip"\n@import Field from "../components/forms/Field.whip"\n' +
        '@import { shout } from "../format"\n' +
        source,
    );
    expect(injection?.lines).toBe(3);
    // A component never imports itself, even when its own name appears in it.
    expect(
      injectAutoImports("Card()\n", file("app/components/Card.whip"), "app/components/Card.whip", table),
    ).toBeNull();
  });

  test("keeps positions: diagnostics and dev comments point at the file as written", () => {
    const table = autoImportTable(root, { components: ["app/components"] });
    const source = "Card(title={1})\np(class=) x\n";
    const injection = injectAutoImports(source, file("app/pages/x.whip"), "app/pages/x.whip", table);
    expect(injection).not.toBeNull();
    if (injection === null) return;
    const result = compile(injection.source, { filename: "app/pages/x.whip", id: "app/pages/x" });
    const error = result.diagnostics.map((d) => restoreDiagnostic(d, injection)).find((d) => d.severity === "error");
    const direct = compile(source, { filename: "app/pages/x.whip", id: "app/pages/x" }).diagnostics[0];
    expect(error?.span).toEqual(direct?.span);
    // Something reported inside the import lines lands at the file's start.
    const early = restoreDiagnostic(
      { ...direct!, span: { start: { offset: 3, line: 1, column: 4 }, end: { offset: 5, line: 1, column: 6 } } },
      injection,
    );
    expect(early.span.start).toEqual({ offset: 0, line: 1, column: 1 });
    const code = "x\n  // app/pages/x.whip:4:1\n// app/pages/x.whip:1:1\n// other.whip:9:1\n";
    expect(restoreDevComments(code, "app/pages/x.whip", 3)).toBe(
      "x\n  // app/pages/x.whip:1:1\n// app/pages/x.whip:1:1\n// other.whip:9:1\n",
    );
    expect(restoreDevComments(code, "app/pages/x.whip", 0)).toBe(code);
  });

  test("specifiers and shadow imports", () => {
    expect(specifierFor("/site/app/pages/index.whip", "/site/app/pages/Card.whip")).toBe("./Card.whip");
    expect(specifierFor("/site/app/pages/index.whip", "pkg/helpers")).toBe("pkg/helpers");
    const table = autoImportTable(root, {
      components: ["app/components"],
      helpers: [{ from: "pkg", names: ["shout"] }],
    });
    const extra = shadowImports('Card(title={shout("x")})\n', file("app/pages/x.whip"), "app/pages/x.whip", table);
    expect(extra).toContain('import Card from "../components/Card.whip";');
    expect(extra).toContain('import { shout } from "pkg";');
    expect(shadowImports("p Hi\n", file("app/pages/x.whip"), "app/pages/x.whip", table)).toBe("");
  });
});

describe("manifest and tools", () => {
  test("the config is read only when it mentions autoImports, and the manifest is written and removed", async () => {
    expect(await configAutoImports(join(root, "app"))).toBeNull();
    const options = await configAutoImports(root);
    expect(options?.components).toEqual(["app/components"]);
    const table = await projectAutoImports(root);
    expect(table?.has("Card")).toBe(true);
    // Cached until a module registers more.
    expect(await projectAutoImports(root)).toBe(table);
    const manifest = readManifest(root);
    expect(manifest?.names).toEqual(["Card", "Field", "shout"]);
    expect(manifestRoot(join(root, "app/pages/index.whip"))).toBe(root);
    expect(tableForFile(join(root, "app/pages/index.whip"))?.has("Field")).toBe(true);
    expect(autoImportNames(join(root, "app/pages/index.whip"))).toEqual(["Card", "Field", "shout"]);

    writeManifest(root, null);
    expect(existsSync(join(root, MANIFEST_PATH))).toBe(false);
    expect(readManifest(root)).toBeNull();
    expect(autoImportNames(join(root, "app/pages/index.whip"))).toEqual([]);
    expect(tableForFile(join(root, "app/pages/index.whip"), Date.now() + 5000)).toBeNull();
    await projectAutoImports(root);
  });

  test("layers and modules add folders once the config turns auto-imports on", async () => {
    resetProjectAutoImports();
    const table = await projectAutoImports(root, () =>
      Promise.resolve([{ dir: join(root, "app/components/forms"), prefix: "Mod" }]),
    );
    expect(table?.has("ModField")).toBe(true);
    resetProjectAutoImports();
    expect(await projectAutoImports(join(root, "app"), () => Promise.resolve([{ dir: root }]))).toBeNull();
    resetProjectAutoImports();
    await projectAutoImports(root);
  });

  test("the loader compiles a page that uses auto-imported names", async () => {
    resetProjectAutoImports();
    const build = await Bun.build({
      entrypoints: [join(root, "app/pages/index.whip")],
      plugins: [whippetPlugin({ root, dev: true })],
      target: "bun",
      external: ["elysia", "whippet-lang/*"],
    });
    expect(build.success).toBe(true);
    const code = (await build.outputs[0]?.text()) ?? "";
    expect(code).toContain("toUpperCase");
    expect(code).toContain('"app/components/Card"');
  });

  test("a compile error keeps its line", async () => {
    resetProjectAutoImports();
    writeFiles(root, { "app/pages/broken.whip": "Card(title={1})\n\np(class=) x\n" });
    const build = await Bun.build({
      entrypoints: [join(root, "app/pages/broken.whip")],
      plugins: [whippetPlugin({ root, dev: true })],
      target: "bun",
      throw: false,
    });
    expect(build.success).toBe(false);
    expect(build.logs.map(String).join("\n")).toContain("app/pages/broken.whip:3:");
    rmSync(join(root, "app/pages/broken.whip"));
  });

  test("whippet check's shadows import the names; the ESLint parser knows them", async () => {
    await projectAutoImports(root);
    const page = posix(join(root, "app/pages/index.whip"));
    const store = createShadowStore((path) => (existsSync(path) ? readFileSync(path, "utf8") : undefined), posix(root));
    const code = store.get(shadowPath(page))?.shadow.code ?? "";
    expect(code).toContain('import Card from "../components/Card.whip";');
    expect(code).toContain('import { shout } from "../format";');
    const { scopeManager } = parseForESLint(readFileSync(page, "utf8"), { filePath: page });
    expect(scopeManager.globalScope?.set.has("Card")).toBe(true);
    const plain = parseForESLint("p Hi\n", null);
    expect(plain.scopeManager.globalScope?.set.has("Card")).toBe(false);
  });
});
