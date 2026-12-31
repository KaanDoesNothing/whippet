/**
 * The server side of `listen` lines (decision 0420): runs a component's topics after its guard and signs them
 * into the token its root carries. Used by the first render and by every action or refresh render.
 */
import type { LiveConfig } from "../live/config";
import type { LiveComponent } from "../live/registry";
import { nowSeconds } from "../live/snapshot";
import type { LiveEnv } from "../live/types";
import type { ResolvedContext } from "../session/types";
import { lastEventId } from "./hub";
import { encodeListenToken, topicList } from "./token";

/**
 * The signed listen token of one render, or `null` when the component has no `listen` line or listens to no
 * topic this time. Call it after the guard: topics may depend on who is asking.
 *
 * @example
 * ```ts
 * const listen = await listenToken(config, ctx, entry, run.env); // "eyJj….Q2x…" or null
 * ```
 */
export async function listenToken(
  config: LiveConfig,
  ctx: ResolvedContext,
  entry: LiveComponent,
  env: LiveEnv,
): Promise<string | null> {
  const topics = entry.live.topics;
  if (topics === undefined) return null;
  const list = topicList(entry.name, (await topics(env)).flat());
  if (list.length === 0) return null;
  return encodeListenToken(await config.keys, {
    c: entry.id,
    k: list,
    u: config.identity(ctx),
    b: config.buildId,
    x: nowSeconds() + config.expiry,
    l: lastEventId(),
  });
}
