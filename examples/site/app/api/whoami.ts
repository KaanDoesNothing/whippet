/**
 * `GET /api/whoami`: the signed-in user, from the session or a personal API token sent as `Authorization: Bearer`
 * (decision 0567). Create a token on /auth/settings, then: `curl -H "Authorization: Bearer whp_…" …/api/whoami`.
 */
import type { ApiContext } from "whippet-lang/app";
import { requireUser } from "whippet-lang/accounts";

export function GET({ ctx }: ApiContext) {
  const user = requireUser(ctx);
  return { name: user.name, email: user.email };
}
