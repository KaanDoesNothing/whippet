const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usdCompact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 1,
});
const day = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" });
const month = new Intl.DateTimeFormat("en-US", { month: "short", timeZone: "UTC" });

export const money = (cents: number) => usd.format(cents / 100);
export const moneyCompact = (cents: number) => usdCompact.format(cents / 100);
/** SQLite stores UTC as "YYYY-MM-DD HH:MM:SS". */
export const date = (value: string) => day.format(new Date(`${value.replace(" ", "T")}Z`));
export const monthName = (value: string) => month.format(new Date(`${value}-01T00:00:00Z`));

/** Smallest round axis maximum that is at least `value` and has a round midpoint. */
export function niceMax(value: number): number {
  if (value <= 0) return 1;
  const power = 10 ** Math.floor(Math.log10(value));
  return ([1, 2, 4, 6, 8, 10].find((step) => step * power >= value) ?? 10) * power;
}
