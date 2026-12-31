/**
 * `whippet-lang/format` (decision 0512): each function, the locale on the server (i18n's request locale through
 * the hook) and per call, UTC dates and the errors.
 */
import { afterEach, describe, expect, test } from "bun:test";
import {
  bytes,
  currency,
  date,
  formatLocale,
  list,
  number,
  relativeTime,
  setFormatLocale,
} from "../../src/format/index";
import { withLocale, type LocaleState } from "../../src/i18n/context";

const NOW = Date.parse("2026-12-30T12:00:00Z");

// The hook `whippet-lang/i18n` set when it was imported, put back after tests that replace it.
const HOOK = Symbol.for("whippet.locale");
const original: unknown = Reflect.get(globalThis, HOOK);

afterEach(() => {
  Reflect.set(globalThis, HOOK, original);
});

describe("relativeTime", () => {
  test("the largest unit that fits, both ways", () => {
    const at = (seconds: number) => relativeTime(NOW + seconds * 1000, { now: NOW });
    expect(at(0)).toBe("now");
    expect(at(-0.4)).toBe("now");
    expect(at(-30)).toBe("30 seconds ago");
    expect(at(-120)).toBe("2 minutes ago");
    expect(at(3 * 3600)).toBe("in 3 hours");
    expect(at(-86400)).toBe("yesterday");
    expect(at(14 * 86400)).toBe("in 2 weeks");
    expect(at(-60 * 86400)).toBe("2 months ago");
    expect(at(-800 * 86400)).toBe("2 years ago");
  });

  test("dates, ISO strings, options and a null `now`", () => {
    expect(relativeTime("2026-12-31T12:00:00Z", { now: new Date(NOW) })).toBe("tomorrow");
    expect(relativeTime(NOW - 86400_000, { now: NOW, numeric: "always" })).toBe("1 day ago");
    expect(relativeTime(NOW - 86400_000, { now: NOW, locale: "de" })).toBe("gestern");
    expect(relativeTime(Date.now() - 120_000, { now: null })).toBe("2 minutes ago");
    expect(relativeTime(Date.now() + 3_600_000)).toBe("in 1 hour");
  });

  test("an invalid date is a TypeError that says what to pass", () => {
    expect(() => relativeTime("soon")).toThrow(/"soon" is not a date/);
  });
});

describe("date, number, currency, list and bytes", () => {
  test("dates are medium and UTC unless told otherwise", () => {
    expect(date("2026-12-30T23:30:00Z")).toBe("Dec 30, 2026");
    expect(date("2026-12-30T23:30:00Z", { timeZone: "Europe/Berlin" })).toBe("Dec 31, 2026");
    expect(date(NOW, { year: "numeric" })).toBe("2026");
    expect(date(new Date(NOW), { dateStyle: "long", locale: "de" })).toBe("30. Dezember 2026");
  });

  test("numbers, money, lists and sizes", () => {
    expect(number(1234.5)).toBe("1,234.5");
    expect(number(0.25, { style: "percent" })).toBe("25%");
    expect(number(10n)).toBe("10");
    expect(currency(19.9, "EUR")).toBe("€19.90");
    expect(currency(19.9, "EUR", { locale: "de" })).toBe("19,90 €");
    expect(list(["Ada", "Grace", "Linus"])).toBe("Ada, Grace, and Linus");
    expect(list(["Ada", "Grace"], { type: "disjunction" })).toBe("Ada or Grace");
    expect(bytes(512)).toBe("512 byte");
    expect(bytes(1_500_000)).toBe("1.5 MB");
    expect(bytes(-2_000)).toBe("-2 kB");
    expect(bytes(3e21, { maximumFractionDigits: 0 })).toBe("3,000,000 PB");
    expect(bytes(1_500, { unitDisplay: "long", locale: "de" })).toBe("1,5 Kilobyte");
  });
});

describe("the locale", () => {
  test('is "en" without a request locale or a document', () => {
    expect(formatLocale()).toBe("en");
  });

  test("follows the request's locale through i18n", () => {
    const state = { locale: "de" } as unknown as LocaleState; // Only `locale` is read here.
    const inside = withLocale(state, () => [formatLocale(), number(1234.5)]);
    expect(inside).toEqual(["de", "1.234,5"]);
    expect(formatLocale()).toBe("en");
  });

  test("a hook that returns nothing useful falls back", () => {
    setFormatLocale(() => "");
    expect(formatLocale()).toBe("en");
    setFormatLocale(() => "fr");
    expect(list(["a", "b"])).toBe("a et b");
  });
});
