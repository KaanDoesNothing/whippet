/**
 * The body limit of server routes (decision 0480). Elysia parses a route's body before the handler runs; a request
 * without `Content-Length` (chunked) would be read whole. The route's parse hook runs first: it refuses a declared
 * length over the limit without reading, and reads a chunked body itself, stopping at the limit, before handing
 * the bytes to Elysia's own parser.
 */
import { readLimited } from "../forms/body";

/**
 * The body a route sees when the request was larger than its limit; the route answers `413`.
 *
 * @example
 * ```ts
 * if (body === TOO_LARGE) return jsonError(413, "The request body is too large.");
 * ```
 */
export const TOO_LARGE: unique symbol = Symbol("whippet.body-too-large");

/** The part of Elysia's context the hooks touch. `request` is writable there: Elysia parses `c.request`. */
export interface BodyLimitContext {
  request: Request;
}

/**
 * A route's `parse` and `transform` hooks that limit its body to `limitOf(request, contentType)` bytes.
 *
 * A request with `Content-Length` over the limit gets {@link TOO_LARGE} without a byte read; within it, Bun's
 * framing holds the body to that length and Elysia parses it as usual. A request without it is read here up to
 * the limit; the bytes go to Elysia's parser in a copy of the request, and `transform` puts the original back, so
 * the handler, `ctx` and `server.requestIP(request)` see the request the server received.
 *
 * @example
 * ```ts
 * app.post("/api/notes", ({ body }) => (body === TOO_LARGE ? tooLarge() : save(body)), bodyLimit(() => 1024 * 1024));
 * ```
 */
export function bodyLimit(limitOf: (request: Request, contentType: string) => number | Promise<number>): {
  readonly parse: (context: BodyLimitContext, contentType: string) => Promise<unknown>;
  readonly transform: (context: BodyLimitContext) => void;
} {
  const originals = new WeakMap<BodyLimitContext, Request>();
  return {
    parse: async (context, contentType) => {
      const request = context.request;
      if (request.body === null) return undefined;
      const limit = await limitOf(request, contentType);
      const declared = request.headers.get("content-length");
      if (declared !== null && Number(declared) > limit) return TOO_LARGE;
      if (declared === null) {
        const bytes = await readLimited(request, limit);
        if (bytes === null) return TOO_LARGE;
        originals.set(context, request);
        context.request = new Request(request.url, { method: request.method, headers: request.headers, body: bytes });
      }
      // With a parse hook, Elysia's fallback parser reads `text/plain` but no other `text/*`; without one it read
      // them all, so they stay strings. Undefined lets Elysia's parser for the content type read the body.
      if (contentType.startsWith("text/") && contentType !== "text/plain") return context.request.text();
      return undefined;
    },
    transform: (context) => {
      const original = originals.get(context);
      if (original === undefined) return;
      originals.delete(context);
      context.request = original;
    },
  };
}
