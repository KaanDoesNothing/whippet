# 0507: Where `fetch` lines may go, and with which cookies

**Status:** accepted, 2026-12-30. Part of [0014](0014-static-spa-and-client-fetch.md). Security-relevant;
extends [0202](0202-security-headers.md) and [0415](0415-runtime-config.md).

## Origins

- Same origin is always allowed. So is the origin of `runtimeConfig.public.apiBase` when it is an absolute URL:
  the author chose it as the backend.
- Any other origin must be listed: `fetch: { origins: ["https://api.example.com"] }` in `whippet.config.ts`.
  Startup stops on an entry that is not an origin (scheme and host only):
  `whippet: fetch.origins: "https://a.test/path" is not an origin. Write the scheme and host only, ...`.
- The list is enforced on the server (no request leaves) and in the browser (the payload tag carries it; no request
  is sent), and added to the policy's `connect-src` when `securityHeaders.contentSecurityPolicy` is set:
  `connect-src` starts from the policy's own `connect-src`, else from `default-src`; a policy with neither, or
  with `*`, restricts nothing and is left as it is.
- Relative URLs are joined to `apiBase` (`"/posts"` with `https://api.example.com/v1` is
  `https://api.example.com/v1/posts`); URLs with a scheme or `//` are used as written.

## Credentials

- Browser: `credentials: "same-origin"` by default, so cookies go only to the page's own origin. `"include"` also
  sends them to listed origins (the API must answer CORS with credentials); `"omit"` sends none.
- Server: the visitor's `cookie` header is forwarded to an in-process call only with `"include"`, and never to other
  origins. Without it an API that reads the session sees a signed-out request, which is the safe default for data
  that ends up in a payload every visitor of a cached page could see.
