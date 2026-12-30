# 0373: Security of served assets

**Status:** accepted, 2026-12-30. Item 4 of [after milestone 9](../plans/after-milestone-9.md); extends the static
file checks of [0113](0113-public-files.md) and [0201](0201-hardening-fixes.md).

## Only the asset graph is served

The asset URL folder maps names to files through a record, not through the file system:

1. The part after `<path>/assets/` must match `<stem>.<16 hex>[.<width>w].<ext>` with a known extension. The
   pattern allows no `/`, `\`, `%`, `:` or leading dot, so encoded traversal, drive letters, NTFS streams and hidden
   files cannot be expressed; anything else falls through to the routes.
2. Without a build, the name must be one the loader recorded, which only happens when a module imports the file. A
   source file next to it, `.env` or a template is never reachable, even under a well-formed name.
3. A resized copy must be a width the record lists ([0372](0372-resized-copies-for-srcset.md)).
4. In a build output the file must be a regular file (`lstat`, so a symbolic link is not followed).

## SVG gets `Content-Security-Policy: sandbox`

An SVG is a document. Shown through `<img>` it runs no scripts, but opened directly (a link, a new tab) it runs its
`<script>` and event attributes with the site's origin: it can read cookies that are not `HttpOnly` and call the
site's endpoints. An SVG from a third party would be stored XSS.

`fileResponse` therefore sends `Content-Security-Policy: sandbox` with every `image/svg+xml` response: the asset
folder, `public/` and prerendered files alike. The sandbox gives the document an opaque origin and no scripts;
`<img>`, CSS backgrounds and `<use>` ignore the header, so pages look the same. The app's own CSP is not added on
top: Elysia keeps headers a response already has ([0202](0202-security-headers.md)), and `sandbox` is stricter than
any policy an app sets for its pages.

Every asset response also carries `X-Content-Type-Options: nosniff`, so a browser never reads a file as another type
than its extension gave.

## Costs a request can cause

Without a build, the first request for a copy resizes once and the result is kept; the number of copies is at most
six per imported image. `Bun.Image` rejects inputs over about 268 million pixels before decoding. The sources are
the author's own files, not uploads; untrusted images should not be imported.
