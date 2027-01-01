# 0913: A refused form post reaches the page, not its prerendered copy

**Status:** accepted, 2027-01-01. Found by the magazine (0910). Builds on [0165](0165-prerender-output-and-serving.md)
and the forms of 0452.

## Problem

A form that works without JavaScript posts to a server route; a refused post redirects back to the form page with
the values and messages in a sealed cookie, and the page reads them with `form.submitted()`. The magazine's
`/contact` page has no parameters, so a prerendered build writes it as a file, and `whippet start` answers
`GET /contact` from that file before any route runs. The redirect after a refused post therefore showed the empty,
prerendered form: no messages, the typed values gone. On Vercel the CDN served the same file. Nothing warned: the
form simply looked broken, and only in production.

## Decision

- `whippet start` skips the prerendered file when the request carries the form cookie (`whippet-form`, or
  `__Secure-whippet-form` in production), so the page renders and shows the messages. The cookie is limited to the
  form's path and lives 60 seconds, so every other request, and the same page a minute later, still gets the file.
- The Vercel output gets a first route that sends a request with that cookie to the function before the filesystem
  is checked (`has: [{ type: "cookie", key: "__Secure-whippet-form" }]`).
- A static host cannot do either; forms need a server there anyway (0302).
- Pages stay prerendered: excluding every form page, as an app author would otherwise have to find out, gives up
  the file for every visitor to serve the few who mistyped.

Tests: `packages/whippet/test/site/units.test.ts` (the prerendered file is skipped with the cookie, kept with other
cookies) and `packages/whippet/test/cli/vercel.test.ts` (the route). The magazine's end-to-end test posts a refused
form to a built server.
