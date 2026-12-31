// app/rates.ts: a cached function with its own key, and invalidation
import { cached, invalidate } from "whippet-lang/storage";

export const exchangeRate = cached(
  async (from: string, to: string) => {
    const response = await fetch(`https://rates.example.com/${from}/${to}`);
    return (await response.json()) as { rate: number };
  },
  { name: "rates", maxAge: "10m", key: (from, to) => `${from}-${to}` },
);

export async function ratesChanged(): Promise<void> {
  await exchangeRate.invalidate("EUR", "USD"); // one entry
  await invalidate("rates"); // every entry of the function
  await invalidate("pages", "/pricing"); // a page cached by a route rule, all its query strings
}
