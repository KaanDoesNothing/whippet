# 0566: Ready pages and routes

**Status:** accepted, 2026-12-30.

- Sign-in, sign-up, forgot and reset password, settings, magic link and code are `.whip` pages in the package with a
  `@route`, answered like file routes (`answerPage`) inside the app's root `_layout.whip`, or a minimal built-in
  layout when there is none. Their forms use `defineForm`, so a refused post comes back with messages and values
  (0452), with and without JavaScript.
- **Override:** a page of the app at the same path wins; the route table is checked before registering. Routes move
  or turn off with `routes: { signIn: "/login", signUp: false }`; paths must be distinct.
- **Builds:** pages normally load by file path. The built-in ones are imported statically and handed to the page
  loader with a new `providePage(file, module)`, so `whippet build` bundles them (found by the `app` template test).
- **Styling:** the UI kit's `tokens.css` and one `auth.css`, every rule inside `:where()`, so the app's classes win.
- **Posts** are `parse: "none"` routes that read the body with the form limits and always run the cross-site check,
  whatever the app's `crossSite` says. Signing out is a post. Settings posts need a browser session (a token is not
  enough), and changing the address or password or deleting the account needs the current password.
- A new API token is shown once through the encrypted one-minute form cookie, never in a URL.
