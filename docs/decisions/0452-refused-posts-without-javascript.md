# 0452: Refused posts without JavaScript

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

A plain post is redirected after it is handled (post, redirect, get), also when it is refused:

1. `form.retry(result, to, extraErrors?)` answers `303` to `to` (a path on this site; anything else throws) with the
   cookie `whippet-form` (`__Secure-whippet-form` in production) holding `[form name, values, errors, expiry]`,
   **sealed with AES-GCM** under a key derived from `secret` for the new purpose `"form"`
   ([0100](0100-key-derivation.md)): `HttpOnly`, `SameSite=Lax`, `Path` set to the target path, `Max-Age=60`. When the
   sealed value would pass 3600 characters, the longest values are dropped first; messages always stay.
2. The page reads it with `load submitted = await contact.submitted()` in `@route`. `answerPage` runs the render in an
   AsyncLocalStorage scope (`inFormScope`) holding the request and the response headers; the first read opens the
   cookie and adds `Set-Cookie: ...; Max-Age=0` and `Cache-Control: no-store` to the page's answer. Outside a page
   render (a live action) `submitted()` is empty.
3. Two forms on one page are told apart by the form's `name`.

## Why

- Rendering the page in the POST answer, as SvelteKit does, needs pages that accept POST, which they do not, and a
  reload would post again. The redirect keeps reload and back safe.
- A cookie, not the URL: values may be personal, and URLs end up in logs and history. Encrypted rather than only
  signed for the same reason, and so a sibling subdomain cannot plant messages.
- Not the session: most forms (contact, sign-up) come from visitors without one, and storing their values would
  create one.

## Consequences

`whippet()` calls `configureForms` (keys, identity, limits) when the app is created. Like `content()`
([0163](0163-collections-in-the-config.md)), forms use the app created last; `retry` and `submitted` throw a clear
error before any app exists.
