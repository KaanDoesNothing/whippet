/**
 * The fast paths of decisions 0251 and 0810 must give exactly what the slow paths gave: escaping through
 * `Bun.escapeHTML`, class names without a split, URLs without cleaning or a regex, attribute names checked once, and
 * TypeScript checks without oxc for plain names.
 */
import { describe, expect, test } from "bun:test";
import { parseSync } from "oxc-parser";
import { checkCode } from "../../src/compiler/ts";
import { attr, classAttr } from "../../src/server/attributes";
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
    const numbers = [0, -0, -1.5, 1e21, 1e-7, NaN, Infinity, -Infinity, Number.MAX_VALUE];
    for (const value of [null, undefined, ...numbers, true, 10n, { toString: () => "<x>'" }, ["a'", "<"]]) {
      expect(escape(value)).toBe(escapeReference(value));
    }
  });

  test("writes the apostrophe as &#39;", () => {
    expect(escape("it's")).toBe("it&#39;s");
    expect(escape("&#x27;'")).toBe("&amp;#x27;&#39;");
    expect(escape("''a'<'")).toBe("&#39;&#39;a&#39;&lt;&#39;");
  });
});

describe("classAttr", () => {
  /** What a template passes for a class part. */
  type Part = string | number | boolean | null | undefined;

  /** `classAttr` as it stood before it remembered its answers (decision 0890). */
  function slowClassAttr(staticHtml: string, parts: readonly Part[]): string {
    const names = new Set<string>();
    const add = (text: string): void => {
      for (const name of text.split(/\s+/)) if (name !== "") names.add(name);
    };
    add(staticHtml);
    for (const part of parts) {
      if (part === null || part === undefined || typeof part === "boolean") continue;
      add(escape(String(part).trim()));
    }
    return names.size === 0 ? "" : ` class="${[...names].join(" ")}"`;
  }

  test("a remembered answer is the answer, also where line breaks fall and after the oldest were dropped", () => {
    const next = random(890);
    const words = ["a", "b", "card", "px-2", "a&b", '"q"', "\n", " ", "\t", "é", " "];
    const pick = (): string => words[Math.floor(next() * words.length)] ?? "";
    const cases: [string, Part[]][] = [
      ["", ["a\nb"]],
      ["", ["a", "b"]],
      ["a", ["\nb"]],
      ["a\n", ["b"]],
      ["", ["", "a"]],
      ["", [null, "a", false, 0]],
    ];
    // Enough different lists to fill the map of 2,048 twice, so early ones are asked again after being dropped.
    for (let i = 0; i < 5000; i += 1) {
      const parts: Part[] = [];
      for (let p = Math.floor(next() * 3); p >= 0; p -= 1) parts.push(`${pick()}${pick()}${String(i % 2500)}`);
      cases.push([next() < 0.5 ? "" : pick(), parts]);
    }
    for (let round = 0; round < 2; round += 1) {
      for (const [staticHtml, parts] of cases) {
        expect(classAttr(staticHtml, parts)).toBe(slowClassAttr(staticHtml, parts));
      }
    }
  });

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

  /** The check without the fast paths of decision 0810, as it stood before them. */
  function slowIsSafeUrl(url: string): boolean {
    // eslint-disable-next-line no-control-regex -- the characters a browser strips, as in the module under test.
    const cleaned = url.replace(/[\t\n\r]/g, "").replace(/^[\u0000- ]+/, "");
    const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(cleaned)?.[1]?.toLowerCase();
    if (scheme === undefined) return true;
    if (["http", "https", "mailto", "tel", "sms"].includes(scheme)) return true;
    return (
      scheme === "data" &&
      /^data:image\/(?:png|gif|jpeg|jpg|webp|avif|bmp|x-icon);base64,[a-z0-9+/]*={0,2}$/i.test(
        cleaned.replace(/\s/g, ""),
      )
    );
  }

  test("the first-character and http(s) fast paths answer as the full check does (decision 0810)", () => {
    const pieces = ["/", "#", "?", ".", "h", "t", "p", "s", ":", "j", "a", "v", "\t", "\n", " ", "\u0001", "ſ", "K"];
    const words = ["https:", "http:", "javascript:", "data:", "HTTPS:", "mailto:", "//x", "", "ftp:"];
    const next = random(7);
    for (let i = 0; i < 20000; i++) {
      let url = "";
      const length = Math.floor(next() * 6);
      for (let j = 0; j < length; j++) {
        url +=
          next() < 0.3
            ? (words[Math.floor(next() * words.length)] ?? "")
            : (pieces[Math.floor(next() * pieces.length)] ?? "");
      }
      expect({ url, safe: isSafeUrl(url) }).toEqual({ url, safe: slowIsSafeUrl(url) });
    }
  });
});

describe("attr", () => {
  test("checks every name, also once it has seen it valid (decision 0810)", () => {
    expect(attr("data-id", 7)).toBe(' data-id="7"');
    expect(attr("data-id", 8)).toBe(' data-id="8"');
    for (let i = 0; i < 2; i++) expect(() => attr("bad name", 1)).toThrow(TypeError);
    for (let i = 0; i < 2; i++) expect(() => attr("onclick", "x")).toThrow(TypeError);
    expect(attr("onclick", null)).toBe("");
    expect(attr("HREF", "javascript:x")).toBe(' HREF="about:invalid#whippet-unsafe-url"');
  });

  test("gives the same answers past the limit of names it keeps", () => {
    for (let i = 0; i < 1100; i++)
      expect(attr(`data-n${String(i)}`, i % 2 === 0)).toBe(` data-n${String(i)}="${String(i % 2 === 0)}"`);
    expect(attr("data-n1099", "<")).toBe(' data-n1099="&lt;"');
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
