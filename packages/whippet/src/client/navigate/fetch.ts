/**
 * Fetches the next page the way the browser would load it, with one extra header so the server (and its logs)
 * can tell a navigation from a full load. The server answers with the same full page either way (decision 0315).
 */

/** The request header navigation sends. */
export const NAVIGATE_HEADER = "x-whippet-navigate";

/**
 * What a fetch produced.
 *
 * - `page`: HTML to swap in, from `url` (the final URL after redirects), with its status;
 * - `reload`: anything else (a 409, another content type, a redirect to another origin, no answer): the browser
 *   must load `url` itself.
 *
 * @example
 * ```ts
 * const outcome: Fetched = { kind: "page", url: "https://a.test/about", status: 200, html: "<!doctype html>…" };
 * ```
 */
export type Fetched =
  | { readonly kind: "page"; readonly url: string; readonly status: number; readonly html: string }
  | { readonly kind: "reload"; readonly url: string };

/**
 * Decides what a response means for navigation, without reading the body. Exported for tests.
 *
 * @example
 * ```ts
 * classify(409, "text/html", "https://a.test/x", "https://a.test"); // "reload"
 * ```
 */
export function classify(
  status: number,
  contentType: string | null,
  finalUrl: string,
  origin: string,
): "page" | "reload" {
  // 409 is the live protocol's "another build" (decision 0181); a page answering it wants a fresh load too.
  if (status === 409 || status === 204 || status === 205) return "reload";
  if (contentType === null || !/^text\/html\b/i.test(contentType.trim())) return "reload";
  try {
    if (new URL(finalUrl).origin !== origin) return "reload";
  } catch {
    return "reload";
  }
  return "page";
}

/**
 * Fetches `url` for navigation. Redirects are followed; a redirect to another origin fails the fetch (same-origin
 * mode), which falls back to a full load that follows it.
 *
 * @example
 * ```ts
 * const outcome = await fetchPage("https://a.test/about", controller.signal);
 * ```
 */
export async function fetchPage(url: string, signal: AbortSignal): Promise<Fetched> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { [NAVIGATE_HEADER]: "1", accept: "text/html, application/xhtml+xml" },
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "follow",
      signal,
    });
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "reload", url };
  }
  const finalUrl = response.url === "" ? url : response.url;
  const kind = classify(response.status, response.headers.get("content-type"), finalUrl, new URL(url).origin);
  if (kind === "reload") return { kind, url: finalUrl };
  try {
    return { kind, url: finalUrl, status: response.status, html: await response.text() };
  } catch (error) {
    if (signal.aborted) throw error;
    return { kind: "reload", url: finalUrl };
  }
}
