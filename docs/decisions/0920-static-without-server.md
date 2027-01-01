# 0920: `--static` lists every server part, and `--without-server` builds without them

**Status:** accepted, 2027-01-01. Finding 1 of [0910](0910-content-dogfooding-findings.md). Amends
[0302](0302-static-build.md); the user left the call to Claude.

## Problem

`whippet build --static` refused any project with `app/server.ts`, server routes or middleware, even when every
page can be prerendered and the server parts are a contact form and two feed routes. The magazine moved them into
a module, left the module out of its static edition with an environment variable, and wrote the feeds with a
script after the build. The check was also inconsistent: it only read paths under `app/`, so the same routes
added by a module were not refused at all, and the static site silently had none of them.

## Decision

- **The report sees modules.** `ModuleHost.addApiRoute`, `addMiddleware` and `addPlugin` record each part with
  its module's name (`ResolvedProject.serverParts`), and the check lists them next to the project's own files:
  `module forms, server route /api/contact (server/contact.ts): ...`. Each line says what the static site loses:
  a server route gets the host's 404, middleware ran while prerendering but runs on no visitor's request, the
  routes and hooks of `app/server.ts` and of plugins answer only on a server.
- **Refusing stays the default.** 0302's reason still holds: a static site that silently drops a form's route is
  broken, and the author should say they know. Nothing found argues for the opposite default.
- **`whippet build --static --without-server` builds anyway.** It prints the same list as part of the build log
  and goes on. A CLI flag, not a config key, because it describes one build of a project that usually has a
  server build too (the magazine has both), and it shows at the place the build is run (`package.json`). It
  needs `--static`, and combines with `--spa`.
- **GET paths still become files.** The app runs while prerendering, so a route or plugin path listed in
  `prerender.routes` (`/feed.xml`) is written as a file (0911): the magazine's feeds need no script.
- **Live components always fail the build**, with or without the flag: their controls would render and then do
  nothing.
- **`WHIPPET_STATIC` is public.** It was already `"1"` while `--static` prerenders (0302, for `404.html`); the
  static guide now documents it, so a page can show an email address instead of a form that could not be sent.
  An environment variable, like `WHIPPET_SECRET`, rather than a new export: it is read where the app is
  configured, and a second real use would earn a function.

## Limits

- The check lists what it can see: a module that changes the app in a hook (`app:created`) rather than with
  `addPlugin` is not listed.
- Links and forms that point at a left-out route are not found; the build cannot know which URLs a page's
  scripts call.

Tests: `packages/whippet/test/deploy/static.test.ts` ("names the server routes, middleware and plugins a module
adds", "refuses server parts by default", "with --without-server, ..."), `examples/magazine/test/static.test.ts`
("the build names each server part it left out").
