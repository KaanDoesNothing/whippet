/**
 * A tiny fake data helper for factories and seeders (decision 0556): names, emails, words, numbers and dates from
 * a seeded generator, so a test that fixes the seed gets the same rows every run. No dependency: a few lists and a
 * 32-bit generator are enough for development data.
 */

/**
 * Fake values. Every call moves the generator on; `email()` also counts, so two emails never collide.
 *
 * @example
 * ```ts
 * const fake = createFake(42);
 * fake.name(); // "Grace Okafor"
 * fake.email(); // "ada.lindqvist1@example.com"
 * ```
 */
export interface Fake {
  /** A whole number from `min` to `max`, both included. */
  int(min?: number, max?: number): number;
  /** A number from `min` (included) to `max` (excluded). */
  float(min?: number, max?: number): number;
  bool(chance?: number): boolean;
  /** One item of `items`. */
  pick<T>(items: readonly T[]): T;
  firstName(): string;
  lastName(): string;
  name(): string;
  /** A unique address under `example.com`, a domain reserved for examples. */
  email(): string;
  word(): string;
  words(count?: number): string;
  sentence(words?: number): string;
  paragraph(sentences?: number): string;
  /** A date within `days` before now (or after now when `days` is negative). */
  date(days?: number): Date;
  uuid(): string;
  /** 1, 2, 3, ... per fake: for values that must be unique. */
  sequence(): number;
}

const FIRST = [
  "Ada",
  "Grace",
  "Alan",
  "Katherine",
  "Linus",
  "Margaret",
  "Dennis",
  "Barbara",
  "Ken",
  "Frances",
  "Edsger",
  "Radia",
  "Tim",
  "Hedy",
  "John",
  "Joan",
  "Guido",
  "Sophie",
  "Brendan",
  "Annie",
];
const LAST = [
  "Lovelace",
  "Hopper",
  "Turing",
  "Johnson",
  "Torvalds",
  "Hamilton",
  "Ritchie",
  "Liskov",
  "Thompson",
  "Allen",
  "Dijkstra",
  "Perlman",
  "Berners",
  "Lamarr",
  "McCarthy",
  "Clarke",
  "Rossum",
  "Wilson",
  "Eich",
  "Easley",
];
const WORDS = [
  "harbour",
  "lantern",
  "meadow",
  "copper",
  "river",
  "signal",
  "orchard",
  "pebble",
  "summit",
  "willow",
  "garden",
  "breeze",
  "canvas",
  "ember",
  "falcon",
  "glacier",
  "island",
  "juniper",
  "kettle",
  "marble",
  "nectar",
  "ocean",
  "prairie",
  "quartz",
  "ribbon",
  "saddle",
  "timber",
  "velvet",
  "whistle",
  "zephyr",
];

/**
 * A fake data helper. The same `seed` gives the same values in the same order.
 *
 * @example
 * ```ts
 * import { createFake } from "whippet-lang/data";
 * const fake = createFake(1);
 * const title = fake.sentence(4);
 * ```
 */
export function createFake(seed = 1): Fake {
  // mulberry32: small, fast and evenly spread, which is all fake data needs. Not for secrets.
  let state = seed >>> 0;
  let count = 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let x = state;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min = 0, max = 1000) => Math.floor(next() * (max - min + 1)) + min;
  const pick = <T>(items: readonly T[]): T => {
    const item = items[Math.floor(next() * items.length)];
    if (item === undefined) throw new TypeError("fake.pick: give at least one item.");
    return item;
  };
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
  const words = (amount = 3) => Array.from({ length: amount }, () => pick(WORDS)).join(" ");
  const sentence = (amount = 6) => `${capital(words(amount))}.`;
  const sequence = () => (count += 1);
  return {
    int,
    float: (min = 0, max = 1) => next() * (max - min) + min,
    bool: (chance = 0.5) => next() < chance,
    pick,
    firstName: () => pick(FIRST),
    lastName: () => pick(LAST),
    name: () => `${pick(FIRST)} ${pick(LAST)}`,
    email: () => `${pick(FIRST)}.${pick(LAST)}${sequence().toString()}@example.com`.toLowerCase(),
    word: () => pick(WORDS),
    words,
    sentence,
    paragraph: (amount = 3) => Array.from({ length: amount }, () => sentence(int(4, 10))).join(" "),
    date: (days = 365) => new Date(Date.now() - next() * days * 86_400_000),
    uuid: () => {
      const bytes = Array.from({ length: 16 }, () => int(0, 255));
      bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
      bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
      const hex = bytes.map((byte) => byte.toString(16).padStart(2, "0")).join("");
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    },
    sequence,
  };
}
