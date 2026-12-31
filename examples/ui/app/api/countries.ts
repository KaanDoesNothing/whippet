// GET /api/countries?q=...: the async combobox's search, a little slow on purpose.
import type { ApiContext } from "whippet-lang/app";
import { COUNTRIES } from "../data";

export async function GET({ url }: ApiContext) {
  await Bun.sleep(50);
  const needle = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  return COUNTRIES.filter((country) => country.label.toLowerCase().startsWith(needle));
}
