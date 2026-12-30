import { afterEach, describe, expect, test } from "bun:test";
import { join } from "node:path";
import { compile, scopeAttribute } from "../../src/compiler/index";
import { compileStylesheet, componentCss } from "../../src/styles/compile";
import { MissingPackageError, loadPackage, member } from "../../src/styles/packages";
import { projectPostcss } from "../../src/styles/postcss";
import { StyleError, langOf, preprocess } from "../../src/styles/preprocess";
import { removeProject, tempProject } from "../cli/helpers";

const roots: string[] = [];
const project = (files: Record<string, string>): string => {
  const root = tempProject(files);
  roots.push(root);
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) removeProject(root);
});

/** Runs the loader's style step and the compiler on one template, as the Bun plugin does. */
async function load(root: string, name: string) {
  const path = join(root, name);
  const source = await Bun.file(path).text();
  const style = await componentCss(source, path, name, root);
  const result = compile(source, {
    filename: name,
    id: name.replace(/\.whip$/, ""),
    ...(style.css === undefined ? {} : { css: style.css }),
  });
  return { result, style, diagnostics: [...result.diagnostics, ...style.diagnostics] };
}

const at = (d: { code: string; span: { start: { line: number; column: number } } }) => [
  d.code,
  d.span.start.line,
  d.span.start.column,
];

describe("preprocessors in @style", () => {
  test("SCSS with a partial next to the template", async () => {
    const root = project({
      "_vars.scss": "$pad: 2rem;\n",
      "Card.whip":
        '@style scss\n  @use "vars";\n  .card {\n    padding: vars.$pad;\n    &:hover { color: red; }\n  }\n\n.card Hi\n',
    });
    const { result, diagnostics } = await load(root, "Card.whip");
    expect(diagnostics).toEqual([]);
    const a = `[${scopeAttribute("Card")}]`;
    expect(result.css).toBe(`.card${a} {\n  padding: 2rem;\n}\n.card${a}:hover {\n  color: red;\n}`);
  });

  test("indented Sass", async () => {
    const root = project({ "A.whip": "@style sass\n  .a\n    color: red\n\np\n" });
    const { result } = await load(root, "A.whip");
    expect(result.css).toContain(`.a[${scopeAttribute("A")}] {\n  color: red;\n}`);
  });

  test("Less, global", async () => {
    const root = project({ "A.whip": "@style less global\n  @c: blue;\n  .a { .b { color: @c; } }\n\np\n" });
    const { result } = await load(root, "A.whip");
    expect(result.css).toBe(".a .b {\n  color: blue;\n}");
  });

  test("a Sass error maps to its .whip line and column", async () => {
    const root = project({ "A.whip": "@props\n  x: string\n\n@style scss\n  .a {\n    color: $missing;\n  }\n\np\n" });
    const { diagnostics } = await load(root, "A.whip");
    expect(diagnostics.map(at)).toEqual([["WHIP3006", 6, 12]]);
    expect(diagnostics[0]?.message).toBe("Undefined variable.");
  });

  test("a Less error maps to its .whip line and column", async () => {
    const root = project({ "A.whip": "@style less\n  .a {\n    color: @missing;\n  }\n\np\n" });
    const { diagnostics } = await load(root, "A.whip");
    expect(diagnostics.map(at)).toEqual([["WHIP3006", 3, 12]]);
    expect(diagnostics[0]?.message).toContain("@missing");
  });

  test("an error in a partial names the partial and points at the header", async () => {
    const root = project({ "_bad.scss": "a { color: $nope; }\n", "A.whip": '@style scss\n  @use "bad";\n\np\n' });
    const { diagnostics } = await load(root, "A.whip");
    expect(diagnostics.map(at)).toEqual([["WHIP3006", 1, 1]]);
    expect(diagnostics[0]?.message).toBe("Undefined variable. (in _bad.scss:1)");
  });

  test("interpolation skips the preprocessor and is reported once, as WHIP4002", async () => {
    const root = project({ "A.whip": "@style scss\n  .a { color: {accent}; }\n\np\n" });
    const { diagnostics, style } = await load(root, "A.whip");
    expect(style).toEqual({ css: "", diagnostics: [] });
    expect(diagnostics.map(at)).toEqual([["WHIP4002", 2, 15]]);
  });

  test("plain CSS without PostCSS is left to the compiler", async () => {
    const root = project({ "A.whip": "@style\n  p { }\n\np\n", "B.whip": "p\n" });
    expect((await load(root, "A.whip")).style).toEqual({ diagnostics: [] });
    expect((await load(root, "B.whip")).style).toEqual({ diagnostics: [] });
  });
});

describe("PostCSS", () => {
  const PLUGIN = `export default { plugins: [{ postcssPlugin: "upper", Declaration(decl) { if (decl.prop === "color") decl.value = decl.value.toUpperCase(); } }] };\n`;

  test("runs the project's config after the preprocessor, for templates and stylesheets", async () => {
    const root = project({
      "postcss.config.mjs": PLUGIN,
      "A.whip": "@style scss\n  .a { color: red; }\n\np\n",
      "B.whip": "@style\n  .b { color: blue }\n\np\n",
      "theme.css": ".t { color: green }\n",
    });
    expect((await load(root, "A.whip")).result.css).toContain("color: RED;");
    expect((await load(root, "B.whip")).result.css).toContain("color: BLUE");
    expect(await compileStylesheet(join(root, "theme.css"), root)).toBe(".t { color: GREEN }");
  });

  test("a config function and plugins by package name", async () => {
    const root = project({
      "postcss.config.js": "export default () => ({ plugins: { postcss: false } });\n",
    });
    const run = await projectPostcss(root);
    expect(await run?.("a{}", join(root, "x.css"))).toBe("a{}");
  });

  test("a missing plugin package is WHIP3007", async () => {
    const root = project({
      "postcss.config.mjs": 'export default { plugins: { "no-such-postcss-plugin-xyz": {} } };\n',
      "A.whip": "@style\n  .a { }\n\np\n",
    });
    const { diagnostics } = await load(root, "A.whip");
    expect(diagnostics.map(at)).toEqual([["WHIP3007", 1, 1]]);
    expect(diagnostics[0]?.message).toContain("`no-such-postcss-plugin-xyz`");
    expect(diagnostics[0]?.suggestion).toContain("bun add -d no-such-postcss-plugin-xyz");
  });

  test("a CSS syntax error from PostCSS keeps its position", async () => {
    const root = project({ "postcss.config.mjs": PLUGIN, "theme.css": "a {\n  color: red;\n" });
    await expect(compileStylesheet(join(root, "theme.css"), root)).rejects.toThrow(/theme\.css:1:1: Unclosed block/);
  });

  test("invalid plugin lists are rejected", async () => {
    const root = project({ "postcss.config.mjs": "export default { plugins: 1 };\n" });
    await expect(projectPostcss(root)).rejects.toThrow("`plugins` must be an array or an object.");
  });
});

describe("stylesheet files", () => {
  test("compiles CSS, SCSS and Less files and checks them", async () => {
    const root = project({
      "a.css": "@charset 'utf-8';\n:root { --x: 1 }\n",
      "b.scss": "$c: red;\n.b { color: $c; }\n",
      "c.less": "@c: red;\n.c { color: @c; }\n",
      "bad.css": "\n\n  a { color: red\n",
      "imports.css": '@import "a.css";\n',
      "bad.scss": "a {\n  b: $x;\n}\n",
    });
    expect(await compileStylesheet(join(root, "a.css"), root)).toBe(":root { --x: 1 }");
    expect(await compileStylesheet(join(root, "b.scss"), root)).toBe(".b {\n  color: red;\n}");
    expect(await compileStylesheet(join(root, "c.less"), root)).toBe(".c {\n  color: red;\n}");
    await expect(compileStylesheet(join(root, "bad.css"), root)).rejects.toThrow(
      "Cannot compile bad.css: bad.css:3:5: This block is never closed.",
    );
    await expect(compileStylesheet(join(root, "imports.css"), root)).rejects.toThrow("`@import` cannot be used");
    await expect(compileStylesheet(join(root, "bad.scss"), root)).rejects.toThrow(
      "Cannot compile bad.scss: bad.scss:2:6: Undefined variable.",
    );
  });

  test("langOf", () => {
    expect([
      langOf("a.CSS"),
      langOf("a.scss"),
      langOf("a.sass"),
      langOf("a.less"),
      langOf("a.txt"),
      langOf("x"),
    ]).toEqual(["css", "scss", "sass", "less", null, null]);
  });
});

describe("optional packages", () => {
  test("a missing package names itself and the install command", async () => {
    const error = await loadPackage("no-such-package-xyz", import.meta.dir, "SCSS").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(MissingPackageError);
    expect(error).toHaveProperty(
      "message",
      "SCSS needs the `no-such-package-xyz` package, which is not installed. Run `bun add -d no-such-package-xyz`.",
    );
  });

  test("member looks through a default export", () => {
    expect(member({ default: { a: 1 } }, "a")).toBe(1);
    expect(member({ a: 2 }, "a")).toBe(2);
    expect(member(null, "a")).toBeUndefined();
    expect(member({ default: 1 }, "a")).toBeUndefined();
  });

  test("preprocess returns CSS unchanged and reports errors as StyleError", async () => {
    expect(await preprocess("css", "a{}", "/x.css", import.meta.dir)).toBe("a{}");
    const error = await preprocess("less", "a { b: @c }", join(import.meta.dir, "x.less"), import.meta.dir).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(StyleError);
    expect(error).toMatchObject({ line: 1, column: 8 });
  });
});
