/**
 * Security tests: one group per escaping context, each run against known XSS payloads.
 */
import { describe, expect, test } from "bun:test";
import {
  BLOCKED_URL,
  attr,
  attrs,
  classAttr,
  escape,
  json,
  lit,
  spread,
  styleAttr,
  text,
} from "../../src/server/runtime";
import { isSafeUrl, isSafeUrlValue, isUrlAttribute } from "../../src/server/url";
import { decodeForCheck } from "../../src/server/entities";
import { isSafeStyle, isSafeStyleValue } from "../../src/server/css";
import {
  ENTITY_OBFUSCATED_PREFIXES,
  MARKUP,
  SAFE_STYLE_VALUES,
  SAFE_URLS,
  UNSAFE_STYLE_VALUES,
  UNSAFE_URLS,
} from "./payloads";

/** A quoted attribute is closed only by its own quote; nothing in the value may end it or open a tag. */
const QUOTED_ATTRIBUTE = /^ [a-z-]+="[^"<>]*"$/;

describe("text context", () => {
  test.each(MARKUP)("%p cannot create markup", (payload) => {
    const out = escape(payload);
    expect(out).not.toMatch(/[<>"']/);
    // Escaping is reversible: the reader sees exactly the value.
    expect(
      out
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&quot;", '"')
        .replaceAll("&#39;", "'")
        .replaceAll("&amp;", "&"),
    ).toBe(payload);
  });
});

describe("quoted attribute context", () => {
  test.each(MARKUP)("%p stays inside the attribute", (payload) => {
    expect(attr("title", payload)).toMatch(QUOTED_ATTRIBUTE);
    expect(attr("data-x", payload)).toMatch(/^ data-x="[^"<>]*"$/);
    expect(text(["a ", " b"], [payload]).html).toMatch(/^[^"<>]*$/);
    expect(classAttr("", [payload])).toMatch(/^ class="[^"<>]*"$/);
  });
});

describe("URL attributes", () => {
  test.each(UNSAFE_URLS)("blocks %p", (url) => {
    expect(isSafeUrl(url)).toBe(false);
    for (const name of ["href", "src", "action", "formaction", "HREF", "xlink:href", "poster", "cite"]) {
      expect(attr(name, url)).toBe(` ${name}="${BLOCKED_URL}"`);
    }
    expect(attr("href", text([""], [url]))).toBe(` href="${BLOCKED_URL}"`);
  });

  test.each(SAFE_URLS)("allows %p", (url) => {
    expect(isSafeUrl(url)).toBe(true);
    expect(attr("href", url)).toBe(` href="${escape(url)}"`);
  });

  test.each(ENTITY_OBFUSCATED_PREFIXES)("literal text %p plus a value is judged after decoding", (prefix) => {
    expect(attr("href", text([prefix, ""], ["alert(1)"]))).toBe(` href="${BLOCKED_URL}"`);
    expect(attr("href", text(["", "x"], [prefix]))).toMatch(/^ href="[^"<>:]*&amp;[^"<>]*"$/);
  });

  test("encoded values cannot hide a scheme, because the value is escaped", () => {
    for (const prefix of ENTITY_OBFUSCATED_PREFIXES) {
      const out = attr("href", `${prefix}alert(1)`);
      // Either blocked or written with its & escaped, which the browser decodes back to plain text.
      if (out !== ` href="${BLOCKED_URL}"`) expect(out).toContain("&amp;");
    }
  });

  test("URL lists: srcset, imagesrcset and ping", () => {
    expect(attr("srcset", "a.png 1x, b.png 2x")).toBe(` srcset="a.png 1x, b.png 2x"`);
    expect(attr("srcset", "a.png 1x, javascript:alert(1) 2x")).toBe(` srcset="${BLOCKED_URL}"`);
    expect(attr("imagesrcset", " javascript:x")).toBe(` imagesrcset="${BLOCKED_URL}"`);
    expect(attr("ping", "/a /b")).toBe(` ping="/a /b"`);
    expect(attr("ping", "/a javascript:x")).toBe(` ping="${BLOCKED_URL}"`);
    expect(isSafeUrlValue("srcset", "")).toBe(true);
  });

  test("only URL attributes are checked", () => {
    expect(isUrlAttribute("title")).toBe(false);
    expect(isUrlAttribute("constructor")).toBe(false);
    expect(attr("title", "javascript:alert(1)")).toBe(` title="javascript:alert(1)"`);
  });

  test("literal template text is trusted like the rest of the template", () => {
    expect(attr("href", lit("javascript:void(0)"))).toBe(` href="javascript:void(0)"`);
  });
});

describe("decodeForCheck", () => {
  test("decodes numeric and ASCII named references, leaves others", () => {
    expect(decodeForCheck("&#106;&#x61;&#X76;&colon;&Tab;&NewLine;&amp&lt;")).toBe("jav:\t\n&<");
    expect(decodeForCheck("&copy; &unknown; & x")).toBe("&copy; &unknown; & x");
    expect(decodeForCheck("&#0;&#xD800;&#x110000;&#99999999999;")).toBe("����");
    expect(decodeForCheck("&constructor;&__proto__;")).toBe("&constructor;&__proto__;");
  });
});

describe("style context", () => {
  test.each(UNSAFE_STYLE_VALUES)("drops the property %p", (value) => {
    expect(isSafeStyleValue(value)).toBe(false);
    expect(styleAttr("", [["color", value]])).toBe("");
    expect(styleAttr("color: red", [["width", value]])).toBe(` style="color: red"`);
    expect(styleAttr("", [["color", text(["", ""], [value])]])).toBe("");
  });

  test.each(SAFE_STYLE_VALUES)("keeps the property %p", (value) => {
    expect(isSafeStyleValue(value)).toBe(true);
    expect(styleAttr("", [["x", value]])).toBe(` style="x: ${escape(value)}"`);
  });

  test("whole style values allow several declarations but no breakout", () => {
    expect(isSafeStyle("color: red; scroll-behavior: smooth")).toBe(true);
    expect(styleAttr("", [[null, "color: red;"]])).toBe(` style="color: red"`);
    expect(styleAttr("", [[null, "x: expression(1)"]])).toBe("");
    expect(styleAttr("", [[null, "behavior: url(x.htc)"]])).toBe("");
    expect(attr("style", "color: red; behavior: url(x.htc)")).toBe("");
    expect(attr("style", "color: red")).toBe(` style="color: red"`);
    expect(attr("style", text(["color: ", ""], ["red; x: url(javascript:alert(1))"]))).toBe("");
  });

  test("entity-obfuscated breakouts in literal text are seen", () => {
    expect(styleAttr("", [["color", text(["red&semi; x", ""], ["y"])]])).toBe("");
    expect(styleAttr("", [["color", text(["&#101;xpression(", ")"], ["1"])]])).toBe("");
  });

  test("values the browser would render go through escaping", () => {
    expect(styleAttr("", [["font-family", `"A" & 'B'`]])).toBe(` style="font-family: &quot;A&quot; &amp; &#39;B&#39;"`);
  });

  test("null, undefined, false and booleans in declarations add nothing", () => {
    expect(
      styleAttr("", [
        ["a", null],
        ["b", undefined],
        ["c", false],
        [null, true],
        [null, null],
      ]),
    ).toBe("");
    expect(styleAttr("", [["a", 0]])).toBe(` style="a: 0"`);
    expect(
      styleAttr("", [
        [null, lit("a: b;")],
        ["c", lit("d")],
      ]),
    ).toBe(` style="a: b; c: d"`);
  });
});

describe("JSON embedding", () => {
  const values = [
    "</script><script>alert(1)</script>",
    "<!--",
    "]]>",
    "a\u2028b\u2029c",
    "&amp; &lt;",
    { "</script>": ["<", ">", "&"] },
  ];

  test.each(values)("%p cannot close a script element or start a reference", (value) => {
    const out = json(value);
    expect(out).not.toMatch(/[<>&\u2028\u2029]/);
    expect(JSON.parse(out)).toEqual(value);
  });

  test("values without a JSON form become null", () => {
    expect(json(undefined)).toBe("null");
    expect(json(() => 1)).toBe("null");
    expect(json(Symbol("x"))).toBe("null");
  });
});

describe("spread attributes", () => {
  const invalidNames = ["a b", `x"`, "x'", "x>", "<x", "x=y", "x/", "`x", "", "a\u0000", "a\u0085", "a\nb"];

  test.each(invalidNames)("rejects the name %p", (name) => {
    expect(() => attrs([spread({ [name]: "v" })])).toThrow(TypeError);
    expect(() => attr(name, "v")).toThrow(TypeError);
  });

  test.each(["onclick", "ONCLICK", "onMouseOver", "srcdoc", "SrcDoc"])("rejects a value for %p", (name) => {
    expect(() => attrs([spread({ [name]: "alert(1)" })])).toThrow(/cannot have a dynamic value/);
    expect(() => attrs([spread({ [name]: true })])).toThrow(TypeError);
    expect(() => attr(name, "alert(1)")).toThrow(TypeError);
    // Omitted values are harmless.
    expect(attrs([spread({ [name]: null })])).toBe("");
  });

  test("a spread cannot replace a literal handler with a dynamic one", () => {
    expect(attrs([["onclick", lit("go()")]])).toBe(` onclick="go()"`);
    expect(() => attrs([["onclick", lit("go()")], spread({ onclick: "evil()" })])).toThrow(TypeError);
  });

  test("__proto__ and constructor keys are plain attributes and pollute nothing", () => {
    const parsed: unknown = JSON.parse(`{"__proto__": {"polluted": "yes"}, "constructor": "c", "title": "t"}`);
    expect(attrs([spread(parsed)])).toBe(` __proto__="[object Object]" constructor="c" title="t"`);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype).not.toHaveProperty("polluted");
  });

  test("inherited, symbol and non-enumerable keys are ignored", () => {
    const value = Object.create({ href: "javascript:alert(1)" }) as Record<string | symbol, unknown>;
    value[Symbol("s")] = "x";
    Object.defineProperty(value, "hidden", { value: "x", enumerable: false });
    value.title = "ok";
    expect(attrs([spread(value)])).toBe(` title="ok"`);
  });

  test("values from a spread are escaped by context", () => {
    expect(
      attrs([
        spread({
          href: "javascript:alert(1)",
          title: `"><script>alert(1)</script>`,
          class: `x" onclick="y`,
          style: "background: url(javascript:alert(1))",
          "style:color": "red; position: fixed",
        }),
      ]),
    ).toBe(
      ` href="${BLOCKED_URL}" title="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;" class="x&quot; onclick=&quot;y"`,
    );
  });

  test("invalid style properties from a spread are rejected", () => {
    expect(() => attrs([spread({ "style:a;b": "x" })])).toThrow(/Invalid style property/);
  });

  test("non-object spreads add nothing", () => {
    expect(attrs([spread(null), spread(undefined), spread("abc"), spread(1)])).toBe("");
  });
});
