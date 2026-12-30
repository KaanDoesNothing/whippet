import { describe, expect, test } from "bun:test";
import { findStop, matchBrace, skipAtom, skipTrivia, stripComments } from "../../src/compiler/style/lex";
import { fnv1a, scopeAttribute } from "../../src/compiler/style/hash";
import { findInterpolations } from "../../src/compiler/style/interpolation";
import { scopeCss } from "../../src/compiler/style/scope";

const A = "data-w-abc1234";
const x = `[${A}]`;
const scoped = (css: string) => scopeCss(css, A);

describe("scopeCss", () => {
  test("scopes rules and keeps declarations as written", () => {
    expect(scoped(".card { padding: 1rem; color: red }").css).toBe(`.card${x} { padding: 1rem; color: red }`);
    expect(scoped("a{color:red}b{}").css).toBe(`a${x}{color:red}b${x}{}`);
  });

  test("scopes rules inside @media, @supports, @container and @layer", () => {
    const css = "@media (min-width: 40em) { .a { x: y } }\n@supports (display: grid) { @media print { b { } } }";
    expect(scoped(css).css).toBe(
      `@media (min-width: 40em) { .a${x} { x: y } }\n@supports (display: grid) { @media print { b${x} { } } }`,
    );
    expect(scoped("@container card (width > 1px) { p {} }").css).toBe(`@container card (width > 1px) { p${x} {} }`);
    expect(scoped("@layer base { p {} }").css).toBe(`@layer base { p${x} {} }`);
  });

  test("scopes nested rules and leaves & alone", () => {
    const css = ".card { color: red; &:hover { color: blue } .title { x: y } > p { } @media print { z: w } }";
    expect(scoped(css).css).toBe(
      `.card${x} { color: red; &:hover { color: blue } .title${x} { x: y } > p${x} { } @media print { z: w } }`,
    );
  });

  test("renames local keyframes and the animations that use them", () => {
    const css =
      "@keyframes spin { from { opacity: 0 } to { opacity: 1 } }\n" +
      "@-webkit-keyframes spin { }\n" +
      ".a { animation: spin 1s infinite, other 2s; animation-name: spin; transition: spin }";
    expect(scoped(css).css).toBe(
      "@keyframes spin-abc1234 { from { opacity: 0 } to { opacity: 1 } }\n" +
        "@-webkit-keyframes spin-abc1234 { }\n" +
        `.a${x} { animation: spin-abc1234 1s infinite, other 2s; animation-name: spin-abc1234; transition: spin }`,
    );
  });

  test("keeps the body of @font-face, @page and unknown at-rules", () => {
    const css =
      '@font-face { font-family: "X"; src: url(x.woff2) }\n@page :first { margin: 0 }\n@property --a { syntax: "<length>" }';
    expect(scoped(css).css).toBe(css);
  });

  test("copies statement at-rules and drops @charset", () => {
    expect(scoped('@charset "utf-8";\n@layer a, b;\np {}').css).toBe(`\n@layer a, b;\np${x} {}`);
    expect(scoped("@namespace svg url(http://www.w3.org/2000/svg)").css).toBe(
      "@namespace svg url(http://www.w3.org/2000/svg)",
    );
  });

  test("reports @import", () => {
    const result = scoped('@import "a.css";\np {}');
    expect(result.problems).toEqual([
      expect.objectContaining({ message: "`@import` cannot be used inside `@style`.", start: 0, end: 15 }),
    ]);
  });

  test("reports blocks that are never closed, stray braces and loose declarations", () => {
    expect(scoped(".a { color: red").problems).toEqual([
      { message: "This block is never closed.", start: 3, end: 4, suggestion: "Add the missing `}`." },
    ]);
    expect(scoped("@media x { .a { }").problems.map((p) => p.message)).toEqual(["This block is never closed."]);
    expect(scoped(".a { } }").problems.map((p) => [p.message, p.start])).toEqual([["This `}` closes no block.", 7]]);
    expect(scoped("color: red;\n.a {}").problems.map((p) => [p.message, p.start, p.end])).toEqual([
      ["A declaration must be inside a rule.", 0, 10],
    ]);
    expect(scoped("color: red").problems).toHaveLength(1);
  });

  test("ignores braces in strings, comments and attribute selectors", () => {
    const css = '/* { */ .a[title="{"]::after { content: "}" } /* } */';
    expect(scoped(css).css).toBe(`/* { */ .a[title="{"]${x}::after { content: "}" } /* } */`);
    expect(scoped(css).problems).toEqual([]);
  });

  test("global styles are checked but not scoped; :global is unwrapped", () => {
    const result = scopeCss(":global(.a) .b { } @keyframes k { }\n.c { animation: k 1s }", null);
    expect(result.css).toBe(".a .b { } @keyframes k { }\n.c { animation: k 1s }");
    expect(scopeCss("@import 'x';", null).problems).toHaveLength(1);
  });

  test("empty and comment-only stylesheets", () => {
    expect(scoped("").css).toBe("");
    expect(scoped("  /* nothing */\n").css).toBe("  /* nothing */\n");
  });
});

describe("lexical helpers", () => {
  test("skipAtom", () => {
    expect(skipAtom('"a{" b', 0, 6)).toBe(4);
    expect(skipAtom("'a\\'b' c", 0, 8)).toBe(6);
    expect(skipAtom('"open', 0, 5)).toBe(5);
    expect(skipAtom("/* c */x", 0, 8)).toBe(7);
    expect(skipAtom("/* open", 0, 7)).toBe(7);
    expect(skipAtom("\\{x", 0, 3)).toBe(2);
    expect(skipAtom("x", 0, 1)).toBe(0);
  });

  test("findStop, matchBrace, skipTrivia, stripComments", () => {
    expect(findStop("a[x='{'] { }", 0, 12)).toEqual({ index: 9, char: "{" });
    expect(findStop("a(;) ;", 0, 6)).toEqual({ index: 5, char: ";" });
    expect(findStop("abc", 0, 3)).toEqual({ index: 3, char: "" });
    expect(matchBrace("a { b { } }", 2, 11)).toBe(10);
    expect(matchBrace("a { '}' ", 2, 8)).toBe(-1);
    expect(skipTrivia("  /* c */ a", 0, 11)).toBe(10);
    expect(stripComments('.a /* x */ .b "/* kept */"')).toBe('.a  .b "/* kept */"');
  });
});

describe("scopeAttribute", () => {
  test("is stable, short and differs between ids", () => {
    expect(fnv1a("")).toBe(0x811c9dc5);
    expect(scopeAttribute("app/components/Card")).toMatch(/^data-w-[0-9a-z]{7}$/);
    expect(scopeAttribute("app/components/Card")).toBe(scopeAttribute("app/components/Card"));
    expect(scopeAttribute("app/components/Card")).not.toBe(scopeAttribute("app/components/Cart"));
  });
});

describe("findInterpolations", () => {
  test.each([
    [".a { color: {accent} }", [{ start: 12, end: 20 }]],
    [".a { color: { accent } }", [{ start: 12, end: 22 }]],
    [".a { width: {theme.size}; height: {sizes[0]}; x: {f(1)} }", [1, 1, 1]],
    [".a { width: {theme?.size} }", [1]],
    [".a { width: #{$w} }", []],
    [".a { @{prop}: 1 }", []],
    [".a { color: red }", []],
    [".a {}", []],
    ['.a { content: "{x}" }', []],
    ["/* {x} */", []],
    [".a { color: {\n accent} }", []],
    [".a { color: {1px} }", []],
  ])("%p", (css, expected) => {
    const found = findInterpolations(css);
    if (expected.every((item) => typeof item === "number")) expect(found).toHaveLength(expected.length);
    else expect(found).toEqual(expected);
  });
});
