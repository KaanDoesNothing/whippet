// app/api/products/index.ts: GET /api/products?q=..., computed at most once a minute per query
import { cached } from "whippet-lang/storage";

async function searchProducts(query: string): Promise<{ name: string }[]> {
  await Bun.sleep(50); // stands in for a slow database or API
  return [{ name: `Result for ${query}` }];
}

export const GET = cached(
  async ({ query }: { readonly request: Request; readonly query: Record<string, string | undefined> }) =>
    searchProducts(query.q ?? ""),
  // The results are the same for every visitor, so the query alone is the key; without `key`, requests that carry
  // a cookie would skip the cache to keep visitors apart.
  { name: "products", maxAge: "1m", key: ({ query }) => query.q ?? "" },
);
