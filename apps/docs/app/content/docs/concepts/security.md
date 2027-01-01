---
title: Security model
description: "The threat model: escaping, cross-site checks, security headers, keys, session cookies, request limits, rate limits and replay."
imports:
  Callout: ../../../components/Callout.whip
---

::Callout(title="A start, for an experiment" tone="warning")
This is Whippet's threat model as it stands today, including live components, whose state travels through the browser. Whippet has had no independent security review. Do not rely on it to protect anything real.

Each defence below has tests in the repository. The page says what Whippet does, what it assumes, and what is left to your code.

## What we assume about an attacker

- They can send any request, with any method, headers, cookies and body, as often as they like.
- They can read everything the server sends them: HTML, cookies they hold, and the state of live components.
- They can keep anything they were sent, such as an old snapshot, and send it again later.
- They can run a website that your signed-in visitors open, and may control a sibling subdomain of yours (shared hosting, user content).
- They cannot read the server's memory, files or environment, and in particular not `secret`.

## Escaping by context

Values in templates are escaped for the place they are written, so data from users cannot become markup or script:

| Context                                                                                                           | What happens                                                                                                                                                                                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Text and quoted attributes                                                                                        | `& < > " '` become entities. Attributes are always written with double quotes.                                                                                                                                                                                                                                                              |
| URL attributes: `href`, `src`, `action`, `srcset`, the SVG animation values `to`, `from` and `values`, and others | The scheme must be on an allow list: `http`, `https`, `mailto`, `tel`, `sms`, relative URLs, and base64 `data:` raster images (never SVG). Anything else, such as `javascript:`, becomes `about:invalid#whippet-unsafe-url`. The check reads the URL as a browser does, so tabs, line breaks and character references cannot hide a scheme. |
| Inline styles                                                                                                     | A value is dropped when it could break out of its declaration or load something: braces, angle brackets, backslashes, comments, `expression(`, `url()` with an unsafe URL and similar.                                                                                                                                                      |
| JSON in a page                                                                                                    | `<`, `>`, `&`, U+2028 and U+2029 are escaped, so the result is safe inside `<script>` and in attributes.                                                                                                                                                                                                                                    |
| `script`, `style`, `on*` attributes, `srcdoc`                                                                     | Dynamic values are a compile error, [WHIP4001](/errors/whip4001). Only literal code written in the template is allowed.                                                                                                                                                                                                                     |
| Attribute spreads                                                                                                 | Names come from data, so the runtime refuses names that could break out of the tag, and event handler names.                                                                                                                                                                                                                                |

`@html` writes a value without escaping. It is for HTML you made safe yourself; the ESLint rule [no-raw-html](/tooling/eslint/no-raw-html) flags every use so each one is reviewed.

## Cross-site requests

Browsers send cookies with requests that other sites start, such as a form posted from another page. To stop another site acting as your signed-in visitor, the plugin checks every request whose method is not GET, HEAD or OPTIONS, for every route of the app:

1. It passes when `crossSite.skip(request)` returns true, or when its `Origin` is listed in `crossSite.allowOrigins`.
2. When the browser sends `Sec-Fetch-Site` (every current browser does), only `same-origin` and `none` pass. **`same-site` is refused too**: a request from a sibling subdomain such as `blog.example.com` to `app.example.com` gets 403, because a sibling subdomain may be run by someone else. List your own sibling origins in `allowOrigins`.
3. Without `Sec-Fetch-Site`, a request without `Origin` passes (no other page started it), one with `Origin: null` is refused, and any other passes only when its host equals the request's `Host`.

A refusal is 403 with a plain-text body; the action endpoint's is in its JSON, like its other answers. No token is needed, so plain HTML forms keep working. GET requests are not checked, so a GET must never change anything. Behind a proxy that rewrites `Host`, browsers without `Sec-Fetch-Site` are refused; keep the header, or list the public origin.

## Security headers

Every response of the app gets these headers, including static files, prerendered pages, refusals, 404 and error pages. A prerendered page also gets the same Content Security Policy and route rule `headers` as the page rendered for that path. A `whippet build --static` folder has no server: the build writes the same headers to `_headers`, which Netlify and Cloudflare Pages read; on other hosts, set them in the host's config. Change one or turn it off with `false` in the plugin's `securityHeaders` option, or turn them all off with `securityHeaders: false`. A route that sets one of them itself keeps its own value.

| Header                       | Default                                                                                                                                      |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `X-Content-Type-Options`     | `nosniff`: a file is never guessed into a script or a page.                                                                                  |
| `Referrer-Policy`            | `strict-origin-when-cross-origin`: other sites see your origin, never paths or query strings.                                                |
| `X-Frame-Options`            | `SAMEORIGIN`: other sites cannot frame your pages (clickjacking).                                                                            |
| `Cross-Origin-Opener-Policy` | `same-origin`: a site that opens yours in a window gets no handle on it. Sign-in popups from another origin need `same-origin-allow-popups`. |

::Callout(title="Content Security Policy is opt-in" tone="note")
Pass `securityHeaders.contentSecurityPolicy` with directives such as `"default-src": ["'self'"]` to send a policy, or set `reportOnly: true` to try one first. Whippet needs no `'unsafe-eval'` and no inline scripts: browser code is compiled ahead of time. It is off by default because a useful policy depends on what your own pages load, and pages in development inline their styles. A source containing `;`, `,` or whitespace stops the server from starting, so a value cannot inject another directive. See [Content Security Policy](/guides/content-security-policy).

## Keys

`secret` is never used directly. Each key is turned into one key per purpose with HKDF-SHA-256 and a label (`whippet-lang session v1`, `whippet-lang snapshot v1`, `whippet-lang csrf v1`), so a value made for one purpose is never accepted for another. Keys shorter than 32 bytes stop the server from starting.

With several keys, the first one signs and encrypts and all of them verify and decrypt, which allows rotation without signing anyone out. Signatures are checked with WebCrypto's verify, which compares in constant time; tags are never compared as strings.

## Session cookies

- **The cookie store encrypts.** Session data is sealed with AES-256-GCM, a fresh random 12-byte IV per cookie and the session key. A visitor can neither read nor change it; a changed byte, a wrong key, a bad shape or an expired session counts as no session, and the cookie is removed.
- **Server stores hold no usable token.** The cookie holds 32 random bytes; the store keeps their SHA-256 hash. A leaked session table cannot be turned into cookies.
- **A new id at every sign-in**, so an id planted before sign-in (session fixation) is worthless after it.
- **The flags:** `HttpOnly`, `SameSite=Lax`, `Path=/`, and in production `Secure` with the `__Host-` prefix, which stops a subdomain from setting or shadowing the cookie.
- **The public id is not the token.** `session.id` is a hash or a random id inside the encrypted payload, so it can appear in logs and, later, in readable component state.

::Callout(title="A cookie session can be replayed until it expires" tone="warning")
With the cookie store, a copy of the cookie stays valid until its `maxAge` runs out, even after the visitor signs out: there is nothing on the server to revoke. Keep `maxAge` short, leave `rolling` off, and use `sqliteSessionStore` where losing access must take effect at once. Either way, load roles and permissions from the database on every request; `requireRole` does.

## Passwords and sign-in

- `hashPassword` uses argon2id with a random salt, through `Bun.password`.
- `verifyPassword` checks an unknown user against a dummy hash, so response times do not reveal which accounts exist.
- `rateLimit` counts in memory, per process, in fixed windows. Its default key is the client address as Bun sees it, with IPv6 addresses counted by their /64 network (one subscriber usually holds a whole /64). It never reads request headers, so a client cannot choose its own key. **Behind a proxy that is the proxy's address**, so every visitor would share one limit: give it a key that reads the address your proxy forwards, or the account name. With `X-Forwarded-For`, take the entry your own proxy appended (the last one behind a single proxy), never the first, which the client writes; `addressKey(address)` applies the same /64 rule. Several instances each count on their own.

## Live component state

::Callout(title="Snapshots are signed, not encrypted" tone="warning")
A live component's props and state travel to the browser and back as a [snapshot](/concepts/snapshot). Snapshots are signed with HMAC-SHA-256, so they cannot be changed, but they are **not encrypted: anyone who receives the page can read them**. Never put secrets in a live component's state or props; the ESLint rule [no-sensitive-state](/tooling/eslint/no-sensitive-state) flags names such as `password` and `token`.

A valid snapshot can be **replayed** until it expires (two hours by default, `live.expiry`): an attacker can send the same state again, or an old one. So an action must check permissions and current data itself, such as whether an order may still move to the next status, rather than trust that the state it receives is the latest. Snapshots are tied to the identity of the session that created them, by default the session's public id, so one cannot be replayed from another account, and signing out ends them on the next action.

## The action endpoint

Live components call their actions with `POST /_whippet` (the `path` option). [One click, browser to server and back](/concepts/one-click) walks through a request; this is what each check defends against.

| Threat                                                           | Defence                                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another site makes a visitor's browser call an action            | The origin check runs on the endpoint even when `crossSite` is `false`, and `crossSite.skip` never applies to it. The body must be `application/json`, which a plain form cannot send.                                                                                                                                                 |
| Huge or endless request bodies                                   | Bodies over `live.maxBody` (1 MiB by default) get 413. The limit counts the bytes as they arrive, so a missing or false `Content-Length` does not help.                                                                                                                                                                                |
| A changed or forged snapshot                                     | The signature is checked in constant time before the payload is parsed. A key from another app, or a key for sessions, does not verify.                                                                                                                                                                                                |
| An old snapshot from before a deploy                             | The build id must match; otherwise 409 and the page reloads. `whippet build` gives every process of one build the same id; without it, set `live.buildId` when several processes serve one deployment.                                                                                                                                 |
| A snapshot taken from another account, or kept after signing out | The snapshot's identity must equal the current one, or 403.                                                                                                                                                                                                                                                                            |
| Setting state the page never offered to change                   | Bindings may only reach the exact paths a `bind:` in the template writes, on state with a `t` schema: a form that binds `form.name` cannot be used to send `form.id`. Segments such as `__proto__`, `constructor` and `prototype` are always refused, and the result must match the schema. Plain-typed state changes only in actions. |
| Calling something that is not an action                          | Only the component's own declared actions are callable. `constructor`, `__proto__`, `toString`, `hasOwnProperty` and every other name on `Object.prototype` are refused, whatever the component declares.                                                                                                                              |
| Arguments of the wrong type or number                            | Exactly one argument per parameter, each checked against its `t` schema without coercion, or 422.                                                                                                                                                                                                                                      |
| A user whose rights changed since the page loaded                | The guard runs before every action, after all the checks above.                                                                                                                                                                                                                                                                        |
| Too many actions                                                 | The `live.rateLimit` hook runs before the guard of every action; returning `false` answers 429.                                                                                                                                                                                                                                        |
| Error details leaking                                            | In production every refusal and error answers with a generic message and an id; the details go to the log.                                                                                                                                                                                                                             |

The endpoint always answers in JSON, never with an HTML page: an error in your `live.rateLimit` or `identity` hook, in the app's `context`, in the session or in a hook of your own Elysia app is a 500 with the error's message in development, or a generic message and an id in production. A thrown `redirect()` is an instruction the browser follows, `Forbidden` is a 403 (the page reloads) and a thrown Elysia `status(...)` keeps the answer you gave it.

Requests are handled independently: two requests carrying the same snapshot each start from it, and neither sees the other's changes. The browser runtime queues a component's requests, but the server does not rely on it.

## Server push and WebSockets

[Real-time updates](/guides/real-time) add a push stream (`POST /_whippet/events`) and WebSocket routes (`app/api/**/socket.ts`).

| Threat                                                | Defence                                                                                                                                                                                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Listening to a topic you may not see                  | The browser never names a topic. The server computes topics from `listen` lines after the guard and signs them, with the component, the identity, the build id and an expiry, into the component's token. A changed or forged token gets 400; a snapshot is not accepted as a token. |
| Using another visitor's token                         | The token's identity must equal the stream request's, or 403.                                                                                                                                                                                                                        |
| A pushed update showing data after access was removed | A push only says "refresh". The refresh is an action request: snapshot, identity and guard are checked again before the loads run.                                                                                                                                                   |
| Leaking data through `publish(topic, detail)`         | The detail reaches every subscriber of the topic. It must be JSON and at most 16 KiB; keep it free of anything a subscriber may not see, and let the load fetch the rest.                                                                                                            |
| Floods of publishes                                   | Each stream sends at most one event per 100 ms, and a component queues at most one refresh. `realtime.maxConnections` (10 000 by default) caps open streams per process.                                                                                                             |
| Another site opening a WebSocket as the visitor       | Browsers do not apply CORS to WebSockets, so the upgrade (a GET) gets the same origin check as actions, with `crossSite.allowOrigins`. The route's `upgrade` hook can refuse it too.                                                                                                 |
| Oversized, malformed or too many WebSocket messages   | Messages over `maxMessage` (64 KiB by default) close the socket with 1009, messages that are not JSON or do not match the `body` schema with 1007, and more than `rateLimit` (60 per 10 seconds by default) with 1008.                                                               |

A WebSocket keeps the `ctx` of its upgrade while it is open; it is not resolved again. Check permissions in `message` when they can change during a connection.

## Other defences

- **Redirects** accept paths, relative URLs and absolute `http(s)` URLs only; `javascript:`, protocol-relative targets (`//host`, `/\host`) and tabs or line breaks throw. An absolute URL may name any host, so check a target taken from the request, such as `?next=`, starts with `/` before passing it on.
- **Static files** are served only from `public/`: each path segment is decoded on its own, and encoded slashes, `..`, hidden files such as `.env`, drive letters and stream names, names ending in a dot or a space, and symbolic links pointing outside are refused. The real path is checked for hidden names as well, so a Windows short name such as `ENV~1` cannot open `.env`.
- **`fetch` lines on the server** reach only the page's own app (in process, never over the network), the `apiBase` origin and the origins listed in `fetch.origins`. A redirect is followed only to one of those origins, at most five times, and an `Authorization` header set by the line is dropped when a redirect changes origin; anything else is an error in the line's `error`, so a listed API, or an open redirect on it, cannot send the server to `localhost` or a cloud metadata address. Each line has a time limit (`fetch.timeout`, 10 seconds) and a size limit (`fetch.maxSize`, 5 MB), so a slow or huge answer ends in the line's `error` instead of holding the render. The page's own origin is `site.url`'s when it is set, never the `Host` header alone; without `site.url`, the page cache keys on the host too, so a forged `Host` cannot fill the entry other visitors get.
- **Blueprints answer only the columns in `fields`.** Filters, sorts, answered fields and writable fields are all opt-in: `fields` is required whenever `list`, `show`, `create` or `update` is enabled, and startup stops without it.
- **Account sessions** name the user by id, `authVersion` and the account's `createdAt`, so a custom store that reuses the id of a deleted account still cannot hand its leftover sessions to the next one. Custom stores should never reuse ids all the same.
- **Errors in production** show a generic page with an id; the details go to the server log.
- **Dependencies** are checked against known advisories by `bun audit` in CI on every change.
- **Query and route parameters** are validated against their schemas before a load runs.

## Not covered yet

- Body limits cover the action endpoint (`live.maxBody`), server routes and blueprints (`http.maxBody`) and form posts (`uploads.maxRequestSize`). Routes you add to Elysia yourself rely on Bun's server limit (128 MiB by default, `maxRequestBodySize`).
- Snapshots are not tied to a page or a tab, only to an identity, so one can be used from any tab of the same session.
- A Content Security Policy is opt-in, see above. When you turn it on, `script-src 'self'` without `'unsafe-eval'` is enough for everything Whippet runs in the browser.
- Rate limits are per process; a shared store for several instances is a later option.
