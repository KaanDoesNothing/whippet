/**
 * The `cssVars` and `css` fields of registry items (decision 0679): parsing refuses CSS that could break out of its
 * place, and merging adds only what the app's stylesheet lacks, once.
 */
import { describe, expect, test } from "bun:test";
import { mergeStylesheet, parseCss, parseCssVars } from "../../src/cli/ui/css";
import { builtInRegistry } from "../../src/cli/ui/registry";

describe("parsing", () => {
  test("plain names and values pass; anything that could close a block is refused", () => {
    expect(parseCssVars({ light: { sidebar: "oklch(0.985 0 0)" } })).toEqual({
      light: { sidebar: "oklch(0.985 0 0)" },
    });
    expect(parseCssVars(undefined)).toBeNull();
    expect(typeof parseCssVars({ light: { x: "red; } body { color: red" } })).toBe("string");
    expect(typeof parseCssVars({ dark: { "a b": "red" } })).toBe("string");
    expect(parseCss({ "@layer base": { body: { "letter-spacing": "0.01em" } } })).toEqual({
      "@layer base": { body: { "letter-spacing": "0.01em" } },
    });
    expect(typeof parseCss({ "body}{": { color: "red" } })).toBe("string");
    expect(typeof parseCss({ body: { color: "red</style>" } })).toBe("string");
  });
});

describe("merging", () => {
  const css = ":root {\n  --radius: 0.5rem;\n  --sidebar: white;\n}\n\n.dark {\n  --radius: 0.5rem;\n}\n";

  test("missing variables join their block; declared ones stay the app's", () => {
    const merged = mergeStylesheet(
      css,
      { light: { sidebar: "black", "sidebar-border": "gray" }, dark: { sidebar: "navy" } },
      {},
    );
    expect(merged).toContain("  --sidebar: white;");
    expect(merged).not.toContain("--sidebar: black");
    expect(merged).toContain("  --sidebar-border: gray;\n}");
    expect(merged).toContain(".dark {\n  --radius: 0.5rem;\n  --sidebar: navy;\n}");
  });

  test("a block the stylesheet lacks is added at the end, and rules once", () => {
    const vars = { theme: { "color-sidebar": "var(--sidebar)" } };
    const rules = { "@layer base": { body: { "letter-spacing": "0.01em" } } };
    const once = mergeStylesheet(css, vars, rules);
    expect(once).toContain("@theme inline {\n  --color-sidebar: var(--sidebar);\n}");
    expect(once).toContain("@layer base {\n  body {\n    letter-spacing: 0.01em;\n  }\n}");
    expect(mergeStylesheet(once, vars, rules)).toBe(once);
  });

  test("the built-in sidebar and chart items carry their variables", async () => {
    const registry = builtInRegistry();
    expect((await registry.item("sidebar"))?.cssVars?.light?.sidebar).toBe("oklch(0.985 0 0)");
    expect((await registry.item("chart"))?.cssVars?.dark?.["chart-1"]).toBeDefined();
  });
});
