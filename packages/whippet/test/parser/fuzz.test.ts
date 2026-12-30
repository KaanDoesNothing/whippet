/**
 * Parser fuzzing: random and mutated inputs must never throw, never hang, and always produce
 * well-formed diagnostics. The generator is seeded, so a failure is reproducible from its iteration.
 */
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DIAGNOSTIC_CODES } from "../../src/compiler/diagnostics";
import { parse } from "../../src/compiler/parser";

const ITERATIONS = 3000;
/** Generous per-input bound: real files parse in a few milliseconds. */
const MAX_MS = 250;

const dir = join(import.meta.dir, "fixtures", "admin");
const corpus = readdirSync(dir).map((name) => readFileSync(join(dir, name), "utf8"));
const ALPHABET = [
  ...Array.from("(){}[]\"'`@|.#/\\\n\t =,:;!?<>$-_*+~^&%"),
  "  ",
  "\n  ",
  "//",
  "/*",
  "*/",
  "${",
  "\\{",
  "@if ",
  "@for x in ",
  "@else",
  "@match ",
  "@case ",
  "@let a = ",
  "@server\n",
  "@style\n",
  "@component A(",
  "on:click={",
  "\r\n",
  "﻿",
  "✓",
  "😀",
];

/** mulberry32: small, fast and good enough to drive mutations. */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mutate(source: string, next: () => number): string {
  const pick = (n: number): number => Math.floor(next() * n);
  let text = source;
  const steps = 1 + pick(6);
  for (let s = 0; s < steps; s++) {
    const at = pick(text.length + 1);
    const length = pick(40);
    switch (pick(6)) {
      case 0:
        text = text.slice(0, at) + text.slice(at + length);
        break;
      case 1:
        text = text.slice(0, at) + (ALPHABET[pick(ALPHABET.length)] ?? "") + text.slice(at);
        break;
      case 2:
        text = text.slice(0, at) + text.slice(at, at + length) + text.slice(at);
        break;
      case 3: {
        const lines = text.split("\n");
        const i = pick(lines.length);
        const j = pick(lines.length);
        [lines[i], lines[j]] = [lines[j] ?? "", lines[i] ?? ""];
        text = lines.join("\n");
        break;
      }
      case 4: {
        const lines = text.split("\n");
        const i = pick(lines.length);
        lines[i] = " ".repeat(pick(7)) + (lines[i] ?? "").trimStart();
        text = lines.join("\n");
        break;
      }
      default:
        text = text.slice(0, at);
    }
  }
  return text;
}

function randomText(next: () => number): string {
  let text = "";
  const length = Math.floor(next() * 200);
  for (let i = 0; i < length; i++) text += ALPHABET[Math.floor(next() * ALPHABET.length)] ?? "";
  return text;
}

function check(source: string, label: string, maxMs = MAX_MS): void {
  const started = performance.now();
  let result: ReturnType<typeof parse>;
  try {
    result = parse(source, "fuzz.whip");
  } catch (error) {
    throw new Error(`${label} threw on ${JSON.stringify(source)}`, { cause: error });
  }
  const elapsed = performance.now() - started;
  if (elapsed > maxMs) throw new Error(`${label} took ${elapsed.toFixed(0)}ms on ${JSON.stringify(source)}`);
  for (const d of result.diagnostics) {
    const ok =
      d.code in DIAGNOSTIC_CODES &&
      d.message.length > 0 &&
      d.span.start.offset >= 0 &&
      d.span.start.offset <= d.span.end.offset &&
      d.span.end.offset <= source.length &&
      d.span.start.line >= 1 &&
      d.span.start.column >= 1;
    if (!ok) throw new Error(`${label} gave a malformed diagnostic ${JSON.stringify(d)} for ${JSON.stringify(source)}`);
  }
}

describe("fuzz", () => {
  test(`${String(ITERATIONS)} mutated and random inputs`, () => {
    const next = random(0x5eed);
    for (let i = 0; i < ITERATIONS; i++) {
      const base = corpus[i % corpus.length] ?? "";
      const source = i % 5 === 4 ? randomText(next) : mutate(base, next);
      check(source, `iteration ${String(i)}`);
    }
    expect(true).toBe(true);
  }, 60_000);

  test("pathological inputs stay fast", () => {
    const inputs = [
      "(".repeat(20_000),
      `p(${"{".repeat(5_000)}`,
      `p ${"{a}".repeat(5_000)}`,
      `@let x = ${"[".repeat(5_000)}`,
      "p\n".repeat(5_000),
      `${"  ".repeat(2_000)}p`,
      Array.from({ length: 300 }, (_, i) => `${"  ".repeat(i)}div`).join("\n"),
      `p(${'a="x" '.repeat(3_000)})`,
      `@server\n  action a()\n${"    x()\n".repeat(3_000)}`,
      "`".repeat(5_000),
      "@if a\n".repeat(2_000),
      "/*".repeat(5_000),
    ];
    for (const [i, source] of inputs.entries()) check(source, `pathological ${String(i)}`, 2_000);
  }, 60_000);

  test("parsing is deterministic", () => {
    const source = corpus[0] ?? "";
    expect(parse(source, "a.whip")).toEqual(parse(source, "a.whip"));
  });
});
