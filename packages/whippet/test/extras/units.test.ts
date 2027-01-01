/**
 * The extras' modules on their own (decisions 0461 to 0468): font options, metrics and resolution, the build's font
 * output, icon lookup and the loader's diagnostics, and robots.txt.
 */
import { describe, expect, test } from "bun:test";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deflateSync } from "node:zlib";
import { fallbackFace, fontMetrics } from "../../src/fonts/metrics";
import { fontSlug, fontsConfig, type FontsOptions } from "../../src/fonts/options";
import { fontCss, resolveFonts } from "../../src/fonts/resolve";
import { buildFonts, createFonts, FONTS_MANIFEST } from "../../src/fonts/serve";
import { googleCssUrl, parseGoogleCss } from "../../src/fonts/google";
import { templateIcons } from "../../src/icons/loader";
import { lookupIcon } from "../../src/icons/sets";
import { addIcons } from "../../src/icons/registry";
import { iconSvg } from "../../src/icons/index";
import { robotsConfig, robotsResponse, writeRobots } from "../../src/router/robots";
import { COLOR_MODE_SCRIPT, colorModeConfig } from "../../src/color-mode/server";
import { buildOgFiles } from "../../src/og/build";

const FIXTURE = join(import.meta.dir, "fixture");
const WOFF2 = join(FIXTURE, "app/fonts/test-sans-400.woff2");
const TTF = join(import.meta.dir, "../../../../examples/site/app/og/inter-bold.ttf");
const temp = (prefix: string) => mkdtempSync(join(tmpdir(), prefix));

/** Wraps a TrueType file in a WOFF container, every table zlib-compressed. */
function toWoff(ttf: Uint8Array): Uint8Array {
  const view = new DataView(ttf.buffer, ttf.byteOffset, ttf.byteLength);
  const count = view.getUint16(4);
  const tables: { tag: number; data: Uint8Array; length: number }[] = [];
  for (let i = 0; i < count; i++) {
    const entry = 12 + i * 16;
    const offset = view.getUint32(entry + 8);
    const length = view.getUint32(entry + 12);
    tables.push({ tag: view.getUint32(entry), data: deflateSync(ttf.subarray(offset, offset + length)), length });
  }
  let size = 44 + count * 20;
  const offsets = tables.map((table) => {
    const at = size;
    size += table.data.byteLength + ((4 - (table.data.byteLength % 4)) % 4);
    return at;
  });
  const out = new Uint8Array(size);
  const w = new DataView(out.buffer);
  w.setUint32(0, 0x774f4646);
  w.setUint16(12, count);
  tables.forEach((table, i) => {
    const entry = 44 + i * 20;
    w.setUint32(entry, table.tag);
    w.setUint32(entry + 4, offsets[i] ?? 0);
    w.setUint32(entry + 8, table.data.byteLength);
    w.setUint32(entry + 12, table.length);
    out.set(table.data, offsets[i] ?? 0);
  });
  return out;
}

describe("font metrics", () => {
  test("WOFF2, TrueType and WOFF give the same metrics", async () => {
    const ttf = await Bun.file(TTF).bytes();
    const plain = fontMetrics(ttf);
    expect(plain.unitsPerEm).toBe(2048);
    expect(plain.ascent).toBeGreaterThan(0);
    expect(plain.descent).toBeLessThan(0);
    expect(fontMetrics(toWoff(ttf))).toEqual(plain);
    const woff2 = fontMetrics(await Bun.file(WOFF2).bytes());
    expect(woff2.unitsPerEm).toBe(2048);
    // Inter's lowercase text is wider than Arial's, so its fallback is scaled up a little, as next/font does.
    expect(fallbackFace("Inter", woff2, "sans-serif")).toMatch(/size-adjust:10[5-9]\.\d+%/);
    expect(fallbackFace("Inter", woff2, "serif")).toContain('src:local("Times New Roman")');
    expect(fallbackFace("Inter", woff2, "monospace")).toContain('src:local("Courier New")');
  });

  test("other files are refused with the reason", () => {
    expect(() => fontMetrics(new Uint8Array(4))).toThrow("too short");
    expect(() => fontMetrics(new TextEncoder().encode("hello, world, not a font"))).toThrow("is not a WOFF2");
    const empty = new Uint8Array(12);
    new DataView(empty.buffer).setUint32(0, 0x00010000);
    expect(() => fontMetrics(empty)).toThrow("no complete head table");
  });
});

describe("font options", () => {
  test("defaults are filled in", () => {
    expect(fontsConfig(undefined)).toEqual([]);
    expect(fontsConfig({ families: [{ name: "Fira Code", source: "google", weights: [700, 400, 400] }] })).toEqual([
      {
        name: "Fira Code",
        slug: "fira-code",
        weights: [400, 700],
        styles: ["normal"],
        source: "google",
        subsets: ["latin", "latin-ext"],
        fallback: "sans-serif",
        preload: true,
      },
    ]);
    expect(fontSlug("  Inter Tight ")).toBe("inter-tight");
  });

  test("every mistake names the family and the fix", () => {
    const bad = (family: object, message: string) => {
      // A plain JavaScript config may pass anything; the checks are what is tested.
      expect(() => fontsConfig({ families: [family] } as unknown as FontsOptions)).toThrow(message);
    };
    // @ts-expect-error -- not a list.
    expect(() => fontsConfig({ families: "Inter" })).toThrow("fonts.families: is not a list");
    bad({ name: 'In"ter', source: "google" }, "fonts.families[0].name");
    bad({ name: "Inter", source: "google", weights: [] }, "fonts.families[0].weights");
    bad({ name: "Inter", source: "google", weights: [1001] }, "fonts.families[0].weights");
    bad({ name: "Inter", source: "google", styles: ["oblique"] }, "fonts.families[0].styles");
    bad({ name: "Inter", source: "" }, "fonts.families[0].source: is missing");
    bad({ name: "Inter", source: "./inter.ttf" }, "is not a .woff2 or .woff file");
    bad({ name: "Inter", source: "google", subsets: ["Latin!"] }, "fonts.families[0].subsets");
    bad({ name: "Inter", source: "google", fallback: "cursive" }, "fonts.families[0].fallback");
    expect(() =>
      fontsConfig({
        families: [
          { name: "Inter", source: "google" },
          { name: "inter", source: "local" },
        ],
      }),
    ).toThrow('"inter" is listed twice');
  });

  test("the CSS API address and answer", () => {
    expect(googleCssUrl({ name: "Inter Tight", weights: [400, 700], styles: ["normal", "italic"] })).toBe(
      "https://fonts.googleapis.com/css2?family=Inter+Tight:ital,wght@0,400;0,700;1,400;1,700&display=swap",
    );
    const faces = parseGoogleCss(
      "/* latin */ @font-face { font-style: italic; font-weight: 100 900; src: url(https://fonts.gstatic.com/x.woff2); unicode-range: U+0000-00FF; }" +
        "/* evil */ @font-face { font-weight: 400; src: url(https://evil.example/x.woff2); }" +
        "/* odd */ @font-face { font-weight: 400; src: url(https://fonts.gstatic.com/y.woff2); unicode-range: }; }",
    );
    expect(faces).toEqual([
      {
        subset: "latin",
        style: "italic",
        weight: "100 900",
        url: "https://fonts.gstatic.com/x.woff2",
        unicodeRange: "U+0000-00FF",
      },
      { subset: "odd", style: "normal", weight: "400", url: "https://fonts.gstatic.com/y.woff2", unicodeRange: null },
    ]);
  });
});

describe("font resolution", () => {
  const fetchNothing = () => Promise.reject(new Error("no network in this test"));

  test("a path is one file for every weight, as a variable font", async () => {
    const root = temp("whippet-fonts-");
    const fonts = await resolveFonts(
      fontsConfig({
        families: [{ name: "Var", source: WOFF2, weights: [100, 900], styles: ["normal", "italic"], preload: false }],
      }),
      { root, cacheDir: join(root, "cache"), fetch: fetchNothing },
    );
    expect(fonts.faces.map((face) => [face.style, face.weight])).toEqual([
      ["normal", "100 900"],
      ["italic", "100 900"],
    ]);
    expect(fonts.preload).toEqual([]);
    expect(fontCss(fonts, (name) => `/f/${name}`)).toContain(
      "font-weight:100 900;font-display:swap;src:url(/f/var-100-900-normal.",
    );
  });

  test("missing files and failed downloads name the family", async () => {
    const root = temp("whippet-fonts-");
    const options = { root, cacheDir: join(root, "cache"), fetch: fetchNothing };
    await expect(
      resolveFonts(fontsConfig({ families: [{ name: "Gone", source: "./gone.woff2" }] }), options),
    ).rejects.toThrow('whippet: fonts: "Gone" names ./gone.woff2, which does not exist');
    await expect(
      resolveFonts(fontsConfig({ families: [{ name: "Test Sans", source: "local", weights: [700] }] }), {
        ...options,
        root: FIXTURE,
      }),
    ).rejects.toThrow("needs app/fonts/test-sans-700.woff2");
    const failing = { ...options, fetch: () => Promise.resolve(new Response("", { status: 500 })) };
    const css = "/* latin */ @font-face { font-weight: 400; src: url(https://fonts.gstatic.com/z.woff2); }";
    const once = {
      ...failing,
      fetch: (url: string) =>
        Promise.resolve(url.includes("googleapis") ? new Response(css) : new Response("", { status: 500 })),
    };
    await expect(
      resolveFonts(fontsConfig({ families: [{ name: "Inter", source: "google", subsets: ["latin"] }] }), once),
    ).rejects.toThrow("could not download https://fonts.gstatic.com/z.woff2 (HTTP 500)");
    await expect(
      resolveFonts(fontsConfig({ families: [{ name: "Inter", source: "google", subsets: ["greek"] }] }), {
        ...options,
        cacheDir: join(root, "other"),
        fetch: () => Promise.resolve(new Response(css)),
      }),
    ).rejects.toThrow('has no "Inter" files in the subsets greek');
  });

  test("whippet build writes the files and a manifest the production server reads without downloading", async () => {
    const out = temp("whippet-fonts-out-");
    const config = { fonts: { families: [{ name: "Test Sans", source: "local" }] } };
    expect(await buildFonts({}, FIXTURE, out)).toBe(0);
    expect(await buildFonts(config, FIXTURE, out)).toBe(1);
    const manifest = await Bun.file(join(out, FONTS_MANIFEST)).text();
    expect(manifest).not.toContain(FIXTURE.replaceAll("\\", "\\\\"));
    const name = /"name":"([^"]+)"/.exec(manifest)?.[1] ?? "";
    expect(existsSync(join(out, "_whippet/assets", name))).toBe(true);
    // Run again: files already there are kept.
    expect(await buildFonts(config, FIXTURE, out)).toBe(1);
    const fonts = createFonts(config.fonts, { root: out, production: true, path: "/_whippet", fetch: fetchNothing });
    const head = (await fonts?.head()) ?? "";
    expect(head).toContain(`/_whippet/assets/${name}`);
    const sheet = /href="(\/_whippet\/fonts\/[^"]+)"/.exec(head)?.[1] ?? "";
    const response = await fonts?.serve(new Request(`http://localhost${sheet}`, { method: "HEAD" }));
    expect(response?.status).toBe(200);
    expect(await response?.text()).toBe("");
    expect(await fonts?.serve(new Request(`http://localhost${sheet}`, { method: "POST" }))).toBeNull();
    expect(await fonts?.serve(new Request("http://localhost/other.css"))).toBeNull();
  });
});

describe("Open Graph build files", () => {
  test("whippet build copies og.fonts to the same paths, where the built server reads them (0630)", async () => {
    const root = temp("whippet-og-root-");
    mkdirSync(join(root, "app/og"), { recursive: true });
    copyFileSync(TTF, join(root, "app/og/Bold.ttf"));
    const out = temp("whippet-og-out-");
    expect(await buildOgFiles({}, root, out)).toBe(0);
    expect(await buildOgFiles({ og: { template: "app/og/Card.whip", fonts: ["app/og/Bold.ttf"] } }, root, out)).toBe(1);
    expect(readFileSync(join(out, "app/og/Bold.ttf"))).toEqual(readFileSync(TTF));
    await expect(buildOgFiles({ og: { fonts: ["app/og/Missing.ttf"] } }, root, out)).rejects.toThrow(
      "og.fonts: app/og/Missing.ttf does not exist",
    );
    await expect(buildOgFiles({ og: { fonts: [TTF] } }, root, out)).rejects.toThrow("is outside the project");
  });
});

describe("icons", () => {
  // A set of its own, with aliases that flip, rotate and loop.
  const root = temp("whippet-icons-");
  mkdirSync(join(root, "node_modules/@iconify-json/fake"), { recursive: true });
  writeFileSync(join(root, "package.json"), "{}");
  writeFileSync(
    join(root, "node_modules/@iconify-json/fake/package.json"),
    JSON.stringify({ name: "@iconify-json/fake", exports: { "./*": "./*" } }),
  );
  writeFileSync(
    join(root, "node_modules/@iconify-json/fake/icons.json"),
    JSON.stringify({
      prefix: "fake",
      width: 20,
      icons: { arrow: { body: "<path/>" }, wide: { body: "<rect/>", width: 40 }, broken: {} },
      aliases: {
        "arrow-left": { parent: "arrow", hFlip: true },
        "arrow-down": { parent: "arrow", vFlip: true, rotate: 1 },
        "arrow-same": { parent: "arrow", rotate: 4 },
        loop: { parent: "loop" },
        orphan: { parent: "nothing" },
      },
    }),
  );

  test("sets, aliases and suggestions", () => {
    expect(lookupIcon("fake:wide", root)).toEqual({ kind: "found", icon: { body: "<rect/>", width: 40, height: 16 } });
    expect(lookupIcon("fake:arrow-left", root)).toEqual({
      kind: "found",
      icon: { body: '<g transform="translate(20 0) scale(-1 1)"><path/></g>', width: 20, height: 16 },
    });
    expect(lookupIcon("fake:arrow-down", root)).toMatchObject({
      icon: { body: '<g transform="translate(0 16) scale(1 -1) rotate(90 10 8)"><path/></g>' },
    });
    expect(lookupIcon("fake:arrow-same", root)).toMatchObject({ icon: { body: "<path/>" } });
    expect(lookupIcon("fake:loop", root).kind).toBe("unknown-icon");
    expect(lookupIcon("fake:orphan", root).kind).toBe("unknown-icon");
    expect(lookupIcon("fake:broken", root).kind).toBe("unknown-icon");
    expect(lookupIcon("fake:arow", root)).toEqual({ kind: "unknown-icon", suggestion: "arrow" });
    expect(lookupIcon("fake:zzzzzzzzzz", root)).toEqual({ kind: "unknown-icon", suggestion: null });
    expect(lookupIcon("lucide:check", root).kind).toBe("found");
    expect(lookupIcon("nope:check", root)).toEqual({ kind: "unknown-set", packageName: "@iconify-json/nope" });
    expect(lookupIcon("Check", root)).toEqual({ kind: "invalid-name" });
  });

  const check = (body: string, imports = '@import { Icon } from "whippet-lang/icons"') =>
    templateIcons(`${imports}\n\n${body}\n`, "app/pages/x.whip", root);

  test("every Icon of a template is checked where it is written", () => {
    const result = check(
      [
        "@if ok",
        '  Icon(name="fake:arow")',
        "@else",
        "  @for x in xs",
        '    Icon(name="nope:x")',
        "  @empty",
        '    Icon(name="Check")',
        "@match kind",
        '  @case "a"',
        "    Icon(name={kind})",
        "  @default",
        "    Icon(size={2})",
        "p",
        '  Icon(name="fake:zzzzzzzzzz")',
      ].join("\n"),
    );
    expect(result.code).toBe("");
    expect(result.diagnostics.map((d) => [d.code, d.span.start.line, d.suggestion])).toEqual([
      ["WHIP3020", 4, 'Did you mean "fake:arrow"?'],
      ["WHIP3020", 7, "Run bun add -d @iconify-json/nope."],
      ["WHIP3020", 9, 'Write the set and the icon: name="lucide:check".'],
      [
        "WHIP3021",
        12,
        'Write name="lucide:check". For an icon that depends on data, use @if or @match with one Icon per name.',
      ],
      [
        "WHIP3021",
        14,
        'Write name="lucide:check". For an icon that depends on data, use @if or @match with one Icon per name.',
      ],
      ["WHIP3020", 16, "Look the name up at https://icones.js.org/collection/fake."],
    ]);
    expect(result.diagnostics[0]?.span.start.column).toBe(8);
  });

  test("the icons a template uses are appended to its module, under any local name", () => {
    const result = check(
      'Card()\n  @slot actions\n    Glyph(name="fake:arrow")',
      '@import { Glyph as Other, Icon as Glyph } from "whippet-lang/icons"',
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.code).toContain('__whippetAddIcons({"fake:arrow":{"body":"<path/>","width":20,"height":16}});');
    expect(check("p Hi").code).toBe("");
    expect(check("p Hi", '@import type { IconProps } from "whippet-lang/icons"').code).toBe("");
    expect(templateIcons("p Hi\n", "x.whip", root)).toEqual({ diagnostics: [], code: "" });
  });

  test("iconSvg refuses icons that were not compiled in and unsafe sizes", () => {
    expect(() => iconSvg({ name: "fake:never" })).toThrow('Icon "fake:never" is not compiled in');
    check('Icon(name="fake:arrow")');
    // The loader's code records the icon when the module runs; here the test records it the same way.
    addIcons({ "fake:arrow": { body: "<path/>", width: 20, height: 16 } });
    expect(iconSvg({ name: "fake:arrow", size: "1.5rem", label: "" })).toBe(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1.5rem" height="1.5rem" viewBox="0 0 20 16" focusable="false" aria-hidden="true"><path/></svg>',
    );
    expect(() => iconSvg({ name: "fake:arrow", size: '1" onload="x' })).toThrow("must be a number or a CSS length");
  });
});

describe("robots.txt", () => {
  const site = { url: "https://example.com" };

  test("rules, crawler lists and the sitemap line", () => {
    expect(robotsConfig(undefined, true)).toBeNull();
    expect(robotsConfig(site, true)).toBeNull();
    expect(robotsConfig({ ...site, robots: false }, true)).toBeNull();
    const config = robotsConfig(
      {
        ...site,
        sitemap: false,
        robots: {
          rules: [
            { userAgent: ["GPTBot", "CCBot"], disallow: ["/"] },
            { userAgent: "*", allow: ["/docs"], disallow: ["/admin", "*.json"] },
            { userAgent: "Slurp" },
          ],
        },
      },
      true,
    );
    expect(config?.text).toBe(
      "User-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n\n" +
        "User-agent: *\nAllow: /docs\nDisallow: /admin\nDisallow: *.json\n\nUser-agent: Slurp\nDisallow:\n",
    );
    expect(robotsConfig({ ...site, robots: { sitemap: true } }, true)?.text).toContain(
      "Sitemap: https://example.com/sitemap.xml",
    );
    expect(robotsConfig({ ...site, robots: { indexable: true } }, false)?.indexable).toBe(true);
    expect(robotsResponse({ text: "x", indexable: true }).headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
  });

  test("values that could add lines are refused", () => {
    expect(() =>
      robotsConfig({ ...site, robots: { rules: [{ userAgent: "*", disallow: ["/a\nSitemap: x"] }] } }, true),
    ).toThrow("site.robots.rules[0].disallow[0]");
    expect(() => robotsConfig({ ...site, robots: { rules: [{ userAgent: "*", allow: ["admin"] }] } }, true)).toThrow(
      'Write a path that starts with "/"',
    );
    expect(() => robotsConfig({ ...site, robots: { rules: [{ userAgent: [] }] } }, true)).toThrow(
      "site.robots.rules[0].userAgent",
    );
    expect(() => robotsConfig({ ...site, robots: { rules: [{ userAgent: "a\r\nb" }] } }, true)).toThrow("on one line");
  });

  test("a static build writes the production file unless the project has one", async () => {
    const dir = temp("whippet-robots-");
    expect(await writeRobots({}, dir)).toBeNull();
    expect(await writeRobots({ site }, dir)).toBeNull();
    const written = await writeRobots({ site: { ...site, robots: true } }, dir);
    expect(written).toBe(join(dir, "robots.txt"));
    expect(await Bun.file(join(dir, "robots.txt")).text()).toContain("Allow: /");
    expect(await writeRobots({ site: { ...site, robots: true } }, dir)).toBeNull();
  });
});

describe("color mode option", () => {
  test("defaults and refusals", () => {
    expect(colorModeConfig(undefined)).toBeNull();
    expect(colorModeConfig(false)).toBeNull();
    expect(colorModeConfig(true)).toEqual({ default: "system", storageKey: "whippet-color-mode", attribute: "class" });
    // @ts-expect-error -- a plain JavaScript config may pass any value.
    expect(() => colorModeConfig({ default: "sepia" })).toThrow("whippet: colorMode.default: is not a mode");
  });
});

/** Just enough of a document for the color mode script, which reads and writes a handful of attributes. */
function fakePage(saved: string | null, systemDark: boolean) {
  const attributes = (initial: Record<string, string>) => {
    const values = new Map(Object.entries(initial));
    return {
      values,
      getAttribute: (name: string) => values.get(name) ?? null,
      setAttribute: (name: string, value: unknown) => void values.set(name, String(value)),
    };
  };
  const classes = new Set<string>();
  const html = {
    ...attributes({}),
    style: {} as Record<string, string>,
    classList: {
      add: (name: string) => void classes.add(name),
      remove: (...names: string[]) => {
        for (const name of names) classes.delete(name);
      },
    },
  };
  const script = attributes({
    "data-w-color-key": "mode",
    "data-w-color-attribute": "class",
    "data-w-color-default": "system",
  });
  // A template writes a bare attribute as `data-color-toggle="true"`; anything but a mode name is a plain toggle.
  const toggle = { ...attributes({ "data-color-toggle": "true" }), closest: () => toggle };
  const system = { ...attributes({ "data-color-toggle": "system" }), closest: () => system };
  const listeners = new Map<string, (event: unknown) => void>();
  const events: unknown[] = [];
  const storage = new Map<string, string>(saved === null ? [] : [["mode", saved]]);
  const document = {
    currentScript: script,
    documentElement: html,
    querySelectorAll: (selector: string) => (selector === "[data-color-toggle]" ? [toggle, system] : []),
    addEventListener: (type: string, listener: (event: unknown) => void) => void listeners.set(type, listener),
    dispatchEvent: (event: { readonly type: string }) => {
      events.push(event);
      listeners.get(event.type)?.(event);
    },
  };
  const localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
  };
  const matchMedia = () => ({ matches: systemDark });
  class CustomEvent {
    constructor(
      readonly type: string,
      readonly init: unknown,
    ) {}
  }
  // The script is the plugin's own constant, run here with stand-ins for the browser globals it reads. Pages load
  // it as a file; only this test turns the text into a function.
  // eslint-disable-next-line @typescript-eslint/no-implied-eval -- running the served script outside a browser.
  const run = new Function("document", "localStorage", "matchMedia", "CustomEvent", COLOR_MODE_SCRIPT) as (
    ...globals: unknown[]
  ) => void; // The Function constructor returns an untyped function; these are its four parameters.
  run(document, localStorage, matchMedia, CustomEvent);
  const click = (target: unknown) => listeners.get("click")?.({ target });
  return { classes, html, toggle, system, listeners, events, storage, click };
}

describe("color mode script (decision 0925)", () => {
  test("sets the mode before paint, from the saved choice, else the system", () => {
    const page = fakePage(null, true);
    expect([...page.classes]).toEqual(["dark"]);
    expect(page.html.style.colorScheme).toBe("dark");
    expect(page.html.values.get("data-w-color-preference")).toBe("system");
    expect([...fakePage("light", true).classes]).toEqual(["light"]);
  });

  test("a data-color-toggle button switches, remembers, tells the store and keeps aria-pressed right", () => {
    const page = fakePage(null, true);
    // The bare toggle is pressed in dark mode; the named one when its mode is the preference.
    page.listeners.get("DOMContentLoaded")?.({});
    expect(page.toggle.values.get("aria-pressed")).toBe("true");
    expect(page.system.values.get("aria-pressed")).toBe("true");
    page.click(page.toggle);
    expect([...page.classes]).toEqual(["light"]);
    expect(page.storage.get("mode")).toBe("light");
    expect(page.toggle.values.get("aria-pressed")).toBe("false");
    expect(page.system.values.get("aria-pressed")).toBe("false");
    expect(page.events).toEqual([{ type: "whippet:color-mode", init: undefined }]);
    page.click(page.system);
    expect(page.storage.get("mode")).toBe("system");
    expect([...page.classes]).toEqual(["dark"]);
    // A click elsewhere does nothing.
    page.click({ closest: () => null });
    expect(page.events).toHaveLength(2);
  });

  test("the store's changes and smooth navigation update the toggles too", () => {
    const page = fakePage("light", false);
    // What setColorMode does in the runtime: apply the mode, then send the event.
    page.html.setAttribute("data-w-color-preference", "dark");
    page.listeners.get("whippet:color-mode")?.({});
    expect(page.toggle.values.get("aria-pressed")).toBe("true");
    page.toggle.setAttribute("aria-pressed", "false");
    page.listeners.get("whippet:navigated")?.({});
    expect(page.toggle.values.get("aria-pressed")).toBe("true");
  });

  test("stays under a kilobyte, since it blocks the first paint", () => {
    expect(new TextEncoder().encode(COLOR_MODE_SCRIPT).byteLength).toBeLessThan(1024);
  });
});
