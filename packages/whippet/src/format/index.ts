/**
 * `whippet-lang/format` (decisions 0015 and 0512): `relativeTime`, `date`, `number`, `currency`, `list` and `bytes`,
 * thin functions over `Intl` that pick the page's locale on their own. On the server that is the request's locale
 * (`i18n`, decision 0290) and in the browser the document's `lang`, `"en"` without either, so a value formats the
 * same on both sides. Dates use UTC unless a `timeZone` is given, because the server's and the visitor's time zones
 * differ. The module has no dependencies and is safe in browser code (decision 0511).
 */

/**
 * Options every function takes: a locale other than the page's.
 *
 * @example
 * ```ts
 * formatNumber(1234.5, { locale: "de" } satisfies LocaleOptions); // "1.234,5"
 * ```
 */
export interface LocaleOptions {
  /** A BCP 47 locale such as `"de"` or `"pt-BR"`. Default: the page's locale. */
  readonly locale?: string;
}

const LOCALE_HOOK = Symbol.for("whippet.locale");

/**
 * The locale formats use: the request's locale on the server (set by `whippet-lang/i18n`), the document's `lang`
 * in the browser, `"en"` otherwise.
 *
 * @example
 * ```ts
 * formatLocale(); // "de" on a German page
 * ```
 */
export function formatLocale(): string {
  const hook: unknown = Reflect.get(globalThis, LOCALE_HOOK);
  if (typeof hook === "function") {
    const found: unknown = Reflect.apply(hook, undefined, []);
    if (typeof found === "string" && found !== "") return found;
  }
  if (typeof document !== "undefined" && document.documentElement.lang !== "") return document.documentElement.lang;
  return "en";
}

/**
 * Sets where the server reads the request's locale; `whippet-lang/i18n` calls it. A function, so this module never
 * imports server code and stays safe in the browser.
 *
 * @example
 * ```ts
 * setFormatLocale(() => currentLocale()?.locale);
 * ```
 */
export function setFormatLocale(read: () => string | undefined): void {
  Reflect.set(globalThis, LOCALE_HOOK, read);
}

// Building an `Intl` formatter is the slow part, so each locale and option set builds one.
const cache = new Map<string, unknown>();

function cached<T>(kind: string, locale: string, options: object, make: () => T): T {
  const key = `${kind}|${locale}|${JSON.stringify(options)}`;
  const known = cache.get(key);
  // Each key's kind names the class that `make` built for it.
  if (known !== undefined) return known as T;
  const made = make();
  cache.set(key, made);
  return made;
}

/** Drops `locale` from options, so the rest goes to `Intl` as it is. */
function split<T extends LocaleOptions>(options: T): { locale: string; rest: Omit<T, "locale"> } {
  const { locale, ...rest } = options;
  return { locale: locale ?? formatLocale(), rest };
}

/**
 * A date, a timestamp in milliseconds or an ISO string.
 *
 * @example
 * ```ts
 * const when: DateInput = "2026-01-31";
 * formatDate(when); // "Jan 31, 2026" in English
 * ```
 */
export type DateInput = Date | number | string;

function time(value: DateInput): number {
  const ms = value instanceof Date ? value.getTime() : typeof value === "number" ? value : Date.parse(value);
  if (Number.isNaN(ms))
    throw new TypeError(
      `format: ${JSON.stringify(String(value))} is not a date. Pass a Date, a timestamp or an ISO string.`,
    );
  return ms;
}

/**
 * Options of {@link relativeTime}.
 *
 * @example
 * ```ts
 * const options: RelativeTimeOptions = { now: clock.now, style: "short" };
 * ```
 */
export interface RelativeTimeOptions extends LocaleOptions {
  /** The moment to compare with. Default: now. `null` also means now, so the `clock` store's server value works. */
  readonly now?: DateInput | null;
  /** `"auto"` (default) writes "yesterday" and "now"; `"always"` writes "1 day ago" and "in 0 seconds". */
  readonly numeric?: "auto" | "always";
  readonly style?: "long" | "short" | "narrow";
}

const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];

/**
 * How long ago or how far ahead `value` is, in the largest unit that fits: "3 minutes ago", "yesterday", "in 2
 * weeks". With the `clock` store as `now`, the text updates every second in browser code.
 *
 * @example
 * ```ts
 * relativeTime(Date.now() - 120_000); // "2 minutes ago"
 * relativeTime("2026-12-31T00:00:00Z", { now: "2026-12-30T00:00:00Z" }); // "tomorrow"
 * ```
 */
export function relativeTime(value: DateInput, options: RelativeTimeOptions = {}): string {
  const { now, ...rest } = options;
  const { locale, rest: intl } = split(rest);
  const seconds = (time(value) - (now === undefined || now === null ? Date.now() : time(now))) / 1000;
  const format = cached(
    "relative",
    locale,
    intl,
    () => new Intl.RelativeTimeFormat(locale, { numeric: "auto", ...intl }),
  );
  const [unit, size] = UNITS.find(([, length]) => Math.abs(seconds) >= length) ?? ["second", 1];
  // `Math.round` turns -0.4 into -0, which reads "0 seconds ago"; `+ 0` makes it 0, "now".
  return format.format(Math.round(seconds / size) + 0, unit);
}

/**
 * Options of {@link date}: `Intl.DateTimeFormat`'s, with a locale.
 *
 * @example
 * ```ts
 * const options: DateOptions = { dateStyle: "long", timeZone: "Europe/Berlin" };
 * ```
 */
export interface DateOptions extends LocaleOptions, Intl.DateTimeFormatOptions {}

const DATE_PARTS = ["weekday", "era", "year", "month", "day", "hour", "minute", "second", "dateStyle", "timeStyle"];

/**
 * A date (and time) in the page's locale. Without style or part options it is `dateStyle: "medium"`; the time zone
 * is UTC unless `timeZone` says otherwise, so the server and the browser agree.
 *
 * @example
 * ```ts
 * date("2026-12-30T12:00:00Z"); // "Dec 30, 2026"
 * date(post.published, { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Berlin" });
 * ```
 */
export function date(value: DateInput, options: DateOptions = {}): string {
  const { locale, rest } = split(options);
  const parts = DATE_PARTS.some((part) => part in rest) ? {} : { dateStyle: "medium" as const };
  const settings = { timeZone: "UTC", ...parts, ...rest };
  return cached("date", locale, settings, () => new Intl.DateTimeFormat(locale, settings)).format(time(value));
}

/**
 * Options of {@link number}: `Intl.NumberFormat`'s, with a locale.
 *
 * @example
 * ```ts
 * const options: NumberOptions = { maximumFractionDigits: 1, style: "percent" };
 * ```
 */
export interface NumberOptions extends LocaleOptions, Intl.NumberFormatOptions {}

/**
 * A number in the page's locale: grouping, decimals, percent, units, compact notation.
 *
 * @example
 * ```ts
 * number(1234.5); // "1,234.5"
 * number(0.25, { style: "percent" }); // "25%"
 * ```
 */
export function number(value: number | bigint, options: NumberOptions = {}): string {
  const { locale, rest } = split(options);
  return cached("number", locale, rest, () => new Intl.NumberFormat(locale, rest)).format(value);
}

/**
 * An amount of money: `currency` is an ISO 4217 code.
 *
 * @example
 * ```ts
 * currency(19.9, "EUR"); // "€19.90"
 * currency(19.9, "EUR", { locale: "de" }); // "19,90 €"
 * ```
 */
export function currency(value: number | bigint, code: string, options: NumberOptions = {}): string {
  return number(value, { ...options, style: "currency", currency: code });
}

/**
 * Options of {@link list}.
 *
 * @example
 * ```ts
 * const options: ListOptions = { type: "disjunction" };
 * ```
 */
export interface ListOptions extends LocaleOptions {
  /** `"conjunction"` (default, "a, b, and c"), `"disjunction"` ("a, b, or c") or `"unit"` ("a, b, c"). */
  readonly type?: "conjunction" | "disjunction" | "unit";
  readonly style?: "long" | "short" | "narrow";
}

/**
 * Items joined the way the page's language joins a list.
 *
 * @example
 * ```ts
 * list(["Ada", "Grace", "Linus"]); // "Ada, Grace, and Linus"
 * ```
 */
export function list(items: Iterable<string>, options: ListOptions = {}): string {
  const { locale, rest } = split(options);
  return cached("list", locale, rest, () => new Intl.ListFormat(locale, rest)).format(items);
}

/**
 * Options of {@link bytes}.
 *
 * @example
 * ```ts
 * const options: BytesOptions = { maximumFractionDigits: 0 };
 * ```
 */
export interface BytesOptions extends LocaleOptions {
  /** Decimals to show at most. Default: 1. */
  readonly maximumFractionDigits?: number;
  /** `"short"` (default, "1.5 MB"), `"long"` ("1.5 megabytes") or `"narrow"` ("1.5MB"). */
  readonly unitDisplay?: "short" | "long" | "narrow";
}

const BYTE_UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte", "petabyte"] as const;

/**
 * A size in bytes in the largest decimal unit (1 kB = 1000 bytes, as file managers and `Intl` count).
 *
 * @example
 * ```ts
 * bytes(1_500_000); // "1.5 MB"
 * bytes(512); // "512 byte", as Intl writes the short unit
 * ```
 */
export function bytes(value: number, options: BytesOptions = {}): string {
  const { locale, rest } = split(options);
  let index = 0;
  let amount = value;
  while (Math.abs(amount) >= 1000 && index < BYTE_UNITS.length - 1) {
    amount /= 1000;
    index += 1;
  }
  const settings: Intl.NumberFormatOptions = {
    style: "unit",
    unit: BYTE_UNITS[index] ?? "byte",
    unitDisplay: rest.unitDisplay ?? "short",
    maximumFractionDigits: rest.maximumFractionDigits ?? 1,
  };
  return cached("number", locale, settings, () => new Intl.NumberFormat(locale, settings)).format(amount);
}
