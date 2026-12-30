/** `GET /api/me`: the signed-in visitor. `_middleware.ts` has already turned the others away. */
import type { ApiContext } from "whippet-lang/app";

export function GET({ session }: ApiContext) {
  return { name: session.data?.name ?? null };
}
