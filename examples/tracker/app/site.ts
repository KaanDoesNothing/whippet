/**
 * The public address. whippet.config.ts gives it to `site.url`, and jobs and tasks build their links with
 * `siteUrl(path)` from `whippet-lang/app`, which reads `site.url` (docs/decisions/0902-site-url-outside-requests.md).
 */
export const SITE_URL = Bun.env.SITE_URL ?? "http://localhost:3000";
