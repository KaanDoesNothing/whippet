/**
 * `_headers` for static hosting (decision 0785). `whippet start` adds the security headers to every response, but a
 * `whippet build --static` folder is served by someone else's server. Netlify and Cloudflare Pages read a `_headers`
 * file at the site's root, so the static build writes the headers the app sends there, for every path.
 */
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { PROBE } from "./not-found";

/**
 * The headers the plugin adds to every response (decisions 0202 and 0468). Taken from a response rather than from
 * the config, so the file holds exactly what the server would send, policy and `fetch` origins included.
 */
const SITE_HEADERS = [
  "content-security-policy",
  "content-security-policy-report-only",
  "x-content-type-options",
  "referrer-policy",
  "x-frame-options",
  "cross-origin-opener-policy",
  "x-robots-tag",
];

/**
 * The `_headers` text for `headers`: one `/*` block with the site-wide headers it has, or `null` when it has none.
 *
 * @example
 * ```ts
 * headersFileText(new Headers({ "x-frame-options": "SAMEORIGIN", etag: "x" }));
 * // "# Written by whippet build --static ...\n/*\n  x-frame-options: SAMEORIGIN\n"
 * ```
 */
export function headersFileText(headers: Headers): string | null {
  const lines = SITE_HEADERS.flatMap((name) => {
    const value = headers.get(name);
    return value === null ? [] : [`  ${name}: ${value}`];
  });
  if (lines.length === 0) return null;
  return (
    "# Written by whippet build --static: the security headers whippet start would send (decision 0785).\n" +
    "# Netlify and Cloudflare Pages read this file; on other hosts, set the same headers in their config.\n" +
    `/*\n${lines.join("\n")}\n`
  );
}

/**
 * Asks the app for a path no page has and writes the site-wide headers of its answer to `<outDir>/_headers`.
 * Returns whether it wrote one: not when the app sends none, or `_headers` already exists (the author's own,
 * copied from `public/`, wins).
 *
 * @example
 * ```ts
 * await writeHeadersFile((request) => app.handle(request), "/repo/site/dist/public"); // true
 * ```
 */
export async function writeHeadersFile(
  handle: (request: Request) => Promise<Response>,
  outDir: string,
): Promise<boolean> {
  const file = join(outDir, "_headers");
  if (existsSync(file)) return false;
  const response = await handle(new Request(`http://localhost${PROBE}`));
  // The body is not needed; reading it releases the response.
  await response.arrayBuffer();
  const text = headersFileText(response.headers);
  if (text === null) return false;
  await writeFile(file, text);
  return true;
}
