/**
 * Fuzzing: inputs mutated from the repository's `.whip` files. Whatever parses without errors must format to
 * text that parses, means the same, and does not change when formatted again. The generator is seeded, so a
 * failure is reproducible from its seed.
 */
import { describe, expect, test } from "bun:test";
import { expectSameMeaning, format, parses, repositoryFiles } from "./helpers";

const ITERATIONS = 1500;
/** Set WHIPPET_FUZZ_SEED to run a different, still reproducible, campaign. */
const SEED = Number(process.env.WHIPPET_FUZZ_SEED ?? 0x5eed);
const corpus = repositoryFiles()
  .map(([, text]) => text)
  .filter(parses);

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

/** Insertions that usually keep a file valid but change its layout. */
const LAYOUT = ["\n", "\n\n", " ", "  ", "// note\n", "\n// note", "\n    // deep note", "\r\n"];
/** Insertions that often break a file; the ones that still parse are the interesting cases. */
const TOKENS = ["(", ")", "{", "}", '"', "'", "`", "|", ".", "#", "@", "//", "\\{", ",", ";", "=", "x", "\n  "];

function mutate(source: string, next: () => number): string {
  const pick = (n: number): number => Math.floor(next() * n);
  let text = source;
  const steps = 1 + pick(5);
  for (let s = 0; s < steps; s++) {
    const at = pick(text.length + 1);
    switch (pick(5)) {
      case 0:
      case 1:
        text = text.slice(0, at) + (LAYOUT[pick(LAYOUT.length)] ?? "") + text.slice(at);
        break;
      case 2:
        text = text.slice(0, at) + (TOKENS[pick(TOKENS.length)] ?? "") + text.slice(at);
        break;
      case 3: {
        // Break or join an attribute list, the formatter's most involved layout.
        const space = text.indexOf(" ", at);
        if (space !== -1) text = `${text.slice(0, space)}\n${" ".repeat(pick(8))}${text.slice(space + 1)}`;
        break;
      }
      default:
        text = text.slice(0, at) + text.slice(at + pick(20));
    }
  }
  return text;
}

describe("fuzzed input that parses", () => {
  test(`${String(ITERATIONS)} mutations: valid output, same meaning, idempotent`, async () => {
    const next = random(SEED);
    let checked = 0;
    for (let i = 0; i < ITERATIONS; i++) {
      const base = corpus[Math.floor(next() * corpus.length)] ?? "";
      const input = mutate(base, next);
      if (!parses(input)) continue;
      checked++;
      const label = `iteration ${String(i)}: ${JSON.stringify(input)}`;
      const printWidth = next() < 0.5 ? 120 : 40;
      let once: string;
      try {
        once = await format(input, { printWidth });
      } catch (error) {
        throw new Error(`${label} threw`, { cause: error });
      }
      if (!parses(once)) throw new Error(`${label} formatted to text with errors:\n${once}`);
      if ((await format(once, { printWidth })) !== once) throw new Error(`${label} is not idempotent:\n${once}`);
      await expectSameMeaning(input, once);
    }
    // Most layout mutations keep files valid; make sure the fuzzer actually exercised the formatter.
    expect(checked).toBeGreaterThan(ITERATIONS / 10);
  }, 120_000);
});
