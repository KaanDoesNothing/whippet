// app/api/health.ts: GET /api/health
import type { ApiContext } from "whippet-lang/app";

export function GET({ ctx }: ApiContext) {
  return { ok: true, signedIn: ctx.session.data !== null };
}
