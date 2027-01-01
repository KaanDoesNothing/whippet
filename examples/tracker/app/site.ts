/**
 * The public address, for links in emails. whippet.config.ts gives the same value to `site.url`; jobs and tasks
 * have no request to read it from, and Whippet has no helper for it (docs/decisions/0870-dogfooding-findings.md).
 */
export const SITE_URL = Bun.env.SITE_URL ?? "http://localhost:3000";

/** An absolute link to a path of the tracker. */
export function siteUrl(path: string): string {
  return new URL(path, SITE_URL).href;
}
