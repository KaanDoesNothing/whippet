/**
 * Absolute links outside a request (decision 0902): jobs, tasks and listeners build links for emails, and have no
 * request to read the address from. The plugin records `site.url` as it starts; {@link siteUrl} reads it.
 */
import { siteUrl as join } from "./site";

interface SiteState {
  /** `site.url` without a trailing slash, or `null` when the config has none. */
  readonly url: string | null;
  readonly production: boolean;
}

// On globalThis, like the mailer: an app whose code loads a second copy of the package still sees the config.
const SITE = Symbol.for("whippet.site");

/**
 * Records the app's `site.url` for {@link siteUrl} (the plugin calls it at startup; `null` forgets it).
 *
 * @example
 * ```ts
 * configureSite({ url: "https://example.com", production: true });
 * ```
 */
export function configureSite(state: SiteState | null): void {
  if (state === null) Reflect.deleteProperty(globalThis, SITE);
  else Reflect.set(globalThis, SITE, state);
}

function current(): SiteState | null {
  const state: unknown = Reflect.get(globalThis, SITE);
  // Only configureSite writes the symbol, always with a SiteState.
  return state === undefined ? null : (state as SiteState);
}

/**
 * The absolute URL of a path of the site, built from `site.url` in `whippet.config.ts`, for links where there is
 * no request: emails sent from a job, a task or a listener. A base path in `site.url` is kept. Without `site.url`
 * it answers a `http://localhost` link (the port from `PORT`, else 3000) in development and tests, and throws in
 * production, where such a link would reach nobody.
 *
 * @example
 * ```ts
 * import { siteUrl } from "whippet-lang/app";
 *
 * // site: { url: "https://tracker.example.com" }
 * siteUrl(`/issues/${issue.id}`); // "https://tracker.example.com/issues/42"
 * ```
 */
export function siteUrl(path: string): string {
  const state = current();
  if (state?.url != null) return join(state.url, path);
  if (state?.production === true) {
    throw new Error(
      `siteUrl(${JSON.stringify(path)}): whippet.config.ts has no \`site.url\`, so there is no address for an ` +
        'absolute link in production. Set site: { url: "https://example.com" } to the public address.',
    );
  }
  return join(`http://localhost:${Bun.env.PORT ?? "3000"}`, path);
}
