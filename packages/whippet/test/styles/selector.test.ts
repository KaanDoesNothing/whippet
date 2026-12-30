import { describe, expect, test } from "bun:test";
import { scopeSelectorList, unwrapGlobalSelectors } from "../../src/compiler/style/selector";

const A = "data-w-abc1234";
const s = (selector: string) => scopeSelectorList(selector, A);
const x = `[${A}]`;

describe("scopeSelectorList", () => {
  test.each([
    // Simple selectors
    [".card", `.card${x}`],
    ["#main", `#main${x}`],
    ["p", `p${x}`],
    ["svg|rect", `svg|rect${x}`],
    ["*", x],
    ["*.a", `.a${x}`],
    ["*:hover", `${x}:hover`],
    ["a.b.c#d", `a.b.c#d${x}`],
    ["[type=text]", `[type=text]${x}`],
    ["input[type='a b']", `input[type='a b']${x}`],
    // Pseudo-classes and pseudo-elements: the attribute goes before them
    ["a:hover", `a${x}:hover`],
    ["a:hover:focus", `a${x}:hover:focus`],
    [".a::before", `.a${x}::before`],
    [".a:not(.b)::after", `.a${x}:not(.b)::after`],
    ["li:nth-child(2n + 1)", `li${x}:nth-child(2n + 1)`],
    [":hover", `${x}:hover`],
    ["::selection", `${x}::selection`],
    [":is(.a, .b) p", `${x}:is(.a, .b) p${x}`],
    [".a:has(> img)", `.a${x}:has(> img)`],
    // Combinators: every compound is scoped, whitespace is kept
    [".a .b", `.a${x} .b${x}`],
    [".a > .b", `.a${x} > .b${x}`],
    [".a>.b", `.a${x}>.b${x}`],
    [".a + .b ~ .c", `.a${x} + .b${x} ~ .c${x}`],
    [".a\n  .b", `.a${x}\n  .b${x}`],
    // Lists
    [".a, .b", `.a${x}, .b${x}`],
    [".a,.b", `.a${x},.b${x}`],
    ["h1,\n  h2", `h1${x},\n  h2${x}`],
    // Strings, escapes and brackets are not split
    ['[data-x="a, b"]', `[data-x="a, b"]${x}`],
    ['[title="> x"] p', `[title="> x"]${x} p${x}`],
    [".a\\:b", `.a\\:b${x}`],
    [".w-1\\/2", `.w-1\\/2${x}`],
    // :global
    [":global(.a)", ".a"],
    [":global(.a .b)", ".a .b"],
    [".a :global(.b)", `.a${x} .b`],
    [":global(body) .x", `body .x${x}`],
    [".a:global(.dark)", ".a.dark"],
    [":GLOBAL(.a)", ".a"],
    // Nesting: compounds with & refer to the scoped parent
    ["&:hover", "&:hover"],
    ["& .child", `& .child${x}`],
    ["> .child", `> .child${x}`],
    [".parent &", `.parent${x} &`],
    // The document's own elements
    [":root", ":root"],
    ["html", "html"],
    ["body", "body"],
    ["BODY.dark", "BODY.dark"],
    [":root.dark .x", `:root.dark .x${x}`],
    ["html[data-theme=dark] p", `html[data-theme=dark] p${x}`],
    ["bodyx", `bodyx${x}`],
    ["html-like", `html-like${x}`],
    // Comments are dropped
    [".a /* c */ .b", `.a${x}  .b${x}`],
    ["  .a  ", `  .a${x}  `],
  ])("%p", (input, output) => {
    expect(s(input)).toBe(output);
  });
});

describe("unwrapGlobalSelectors", () => {
  test("removes :global wrappers and keeps everything else", () => {
    expect(unwrapGlobalSelectors(":global(.a) b, :global(c)")).toBe(".a b, c");
    expect(unwrapGlobalSelectors(".a > .b")).toBe(".a > .b");
  });
});
