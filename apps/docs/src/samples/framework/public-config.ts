// In browser code: the public part only
import { publicConfig } from "whippet-lang/client";

export async function search(query: string): Promise<unknown> {
  const response = await fetch(`${publicConfig().apiBase}/search?q=${encodeURIComponent(query)}`);
  return response.json();
}
