/**
 * The fast paths of decision 0251 must give exactly what the slow paths gave: escaping through `Bun.escapeHTML`,
 * class names without a split, URLs without cleaning, and TypeScript checks without oxc for plain names.
 */
import { describe, expect, test } from "bun:test";
import { parseSync } from "oxc-parser";
import { checkCode } from "../../src/compiler/ts";
import { classAttr } from "../../src/server/attributes";
import { escape, escapeReference } from "../../src/server/escape";
import { isSafeUrl } from "../../src/server/url";

/** A small deterministic generator, so a failure can be reproduced. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

const ALPHABET = [
  "a",
  "Z",
  "0",
  " ",
  "&",
  "<",
  ">",
  '"',
  "'",
  "&#x27;",
  "&amp;",
  "é",
  " ",
  "\ud83d",
  "\ude00",
  "\u0000",
];

function randomText(next: () => number): string {
  let text = "";
  const length = Math.floor(next() * 24);
  for (let i = 0; i < length; i++) text += ALPHABET[Math.floor(next() * ALPHABET.length)] ?? "";
  return text;
}

describe("escape", () => {
  test("matches the regex implementation on generated text", () => {
    const next = random(42);
    for (let i = 0; i < 20000; i++) {
      const text = randomText(next);
      expect(escape(text)).toBe(escapeReference(text));
    }
  });

  test("matches on values that are not strings", () => {
    for (const value of [null, undefined, 0, -1.5, true, 10n, { toString: () => "<x>'" }, ["a'", "<"]]) {
      expect(escape(value)).toBe(escapeReference(value));
    }
  });

  test("writes the apostrophe as &#39;", () => {
    expect(escape("it's")).toBe("it&#39;s");
    expect(escape("&#x27;'")).toBe("&amp;#x27;&#39;");
  });
});

describe("classAttr", () => {
  test("splits, trims and deduplicates as before", () => {
    expect(classAttr("card  big", ["big", " x\ty ", null, false, "card"])).toBe(' class="card big x y"');
    expect(classAttr("", [""])).toBe("");
    expect(classAttr(" a", [])).toBe(' class="a"');
  });
});

describe("isSafeUrl", () => {
  test("cleans tabs, line breaks and leading controls only when there are some", () => {
    expect(isSafeUrl("/users/1")).toBe(true);
    expect(isSafeUrl("java\tscript:alert(1)")).toBe(false);
    expect(isSafeUrl("\u0001 javascript:alert(1)")).toBe(false);
    expect(isSafeUrl("https://example.com/a\nb")).toBe(true);
  });
});

const SCAFFOLD = { expression: ["(", "\n)"], pattern: ["for (const ", "\n of []);"] } as const;

/** What oxc says about `code` in the scaffold `checkCode` uses: true when it is valid and fills the scaffold. */
function oxcAccepts(code: string, kind: keyof typeof SCAFFOLD): boolean {
  const [prefix, suffix] = SCAFFOLD[kind];
  const source = prefix + code + suffix;
  const result = parseSync("whip.ts", source, { lang: "ts", sourceType: "module" });
  const statement = result.program.body[0];
  return result.errors.length === 0 && result.program.body.length === 1 && statement?.end === source.length;
}

const WORDS = (
  "await break case catch class const continue debugger default delete do else enum export extends false finally " +
  "for function if implements import in instanceof interface let new null package private protected public " +
  "return static super switch this throw true try typeof var void while with yield arguments eval undefined " +
  "async of get set type as any declare abstract readonly keyof infer is asserts unique never unknown object " +
  "constructor prototype __proto__ $ _ $w row user2 NaN Infinity"
).split(" ");

describe("checkCode fast path", () => {
  const cases: string[] = [
    ...WORDS,
    ...WORDS.map((word) => `user.${word}`),
    ...WORDS.map((word) => `${word}.x`),
    ...WORDS.map((word) => `a?.${word}`),
    "0",
    "1",
    "12.5",
    "01",
    "1.",
    '"a"',
    "'b'",
    '""',
    '"a\\"b"',
    "a..b",
    "a?.",
    "a.1",
    "1a",
  ];

  test("accepts a plain name, path or literal exactly when oxc does", () => {
    for (const code of cases) {
      for (const kind of ["expression", "pattern"] as const) {
        const fast = checkCode(code, kind).length === 0;
        expect({ code, kind, valid: fast }).toEqual({ code, kind, valid: oxcAccepts(code, kind) });
      }
    }
  });
});
