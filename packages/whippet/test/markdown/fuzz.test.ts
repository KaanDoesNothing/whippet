/**
 * Random Markdown built from hostile fragments: the compiler never throws, every diagnostic has a valid code and
 * span, and without raw HTML no tag or unsafe URL from the source reaches the static output.
 */
import { expect, test } from "bun:test";
import { DIAGNOSTIC_CODES } from "../../src/compiler/diagnostics";
import { compileMd } from "./load";

const ITERATIONS = 1500;

const FRAGMENTS = [
  "# Title",
  "## <script>alert(1)</script>",
  "Text with *em* and **strong**",
  "<script>alert(1)</script>",
  "<img src=x onerror=alert(1)>",
  "<div onclick='x'>",
  "</div>",
  "[x](javascript:alert(1))",
  "[x](<java&#115;cript:x>)",
  "![i](vbscript:x)",
  "<javascript:alert(1)>",
  "[r]: javascript:alert(1)",
  "[r]",
  "```",
  "```js",
  "~~~",
  "    indented <b>",
  "::Callout",
  '::Callout(title="x {frontmatter.title}")',
  "::Callout(",
  "::",
  "::lower",
  "  child line",
  "  ::Callout",
  "- item",
  "1. item",
  "> quote",
  "| a | b |",
  "|---|---|",
  "---",
  "{expr}",
  "\u0000",
  "WHIPMD0X0X",
  "<!-- c -->",
  "",
  "\t",
];
const HEAD = "---\ntitle: T\nimports:\n  Callout: ./Callout.whip\n---\n";

/** A small seeded generator, so a failure reproduces. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

test("random Markdown compiles safely", () => {
  const next = random(42);
  for (let i = 0; i < ITERATIONS; i++) {
    const lines = Array.from(
      { length: 1 + Math.floor(next() * 12) },
      () => FRAGMENTS[Math.floor(next() * FRAGMENTS.length)] ?? "",
    );
    const source = (next() < 0.5 ? HEAD : "") + lines.join("\n");
    const result = compileMd(source);
    for (const d of result.diagnostics) {
      expect(d.code in DIAGNOSTIC_CODES).toBe(true);
      expect(d.span.start.offset).toBeGreaterThanOrEqual(0);
      expect(d.span.end.offset).toBeLessThanOrEqual(source.length);
      expect(d.span.start.offset).toBeLessThanOrEqual(d.span.end.offset);
    }
    const failed = result.diagnostics.some((d) => d.severity === "error");
    expect(result.code === "").toBe(failed);
    // Static HTML is in JSON string literals: the hostile tags may only appear escaped, and URLs only blocked.
    // (`headings` holds plain text, which the template showing it escapes, so only the render body counts.)
    const body = result.code.slice(result.code.indexOf("async render("));
    expect(body).not.toMatch(/<script|<img src=x|<div|href=\\"java|src=\\"vbscript/i);
  }
});
