/**
 * Dates for Calendar's first render (decision 0676): ISO day strings (`2026-12-31`), in UTC, so the server and the
 * browser agree on every day whatever their time zones. The browser code of Calendar repeats the same arithmetic.
 */

/**
 * Today as an ISO day, in UTC.
 *
 * @example
 * ```ts
 * todayIso(); // "2026-12-31"
 * ```
 */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

/**
 * The 42 days a month's grid shows (six weeks), starting on `weekStartsOn` (0 is Sunday), with the days of the
 * months before and after that fill the first and last weeks.
 *
 * @example
 * ```ts
 * monthDays("2026-12", 1)[0]; // "2026-11-30", the Monday before December 1
 * ```
 */
export function monthDays(month: string, weekStartsOn: number): string[] {
  const [year = 1970, number = 1] = month.split("-").map(Number);
  const first = new Date(Date.UTC(year, number - 1, 1));
  const offset = (first.getUTCDay() - weekStartsOn + 7) % 7;
  return Array.from({ length: 42 }, (_, index) =>
    new Date(Date.UTC(year, number - 1, 1 - offset + index)).toISOString().slice(0, 10),
  );
}
