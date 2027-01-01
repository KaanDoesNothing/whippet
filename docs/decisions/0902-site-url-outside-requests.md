# 0902: `siteUrl(path)` for links outside a request

**Status:** accepted by the lead, 2027-01-01. Closes finding 7 of [0870](0870-dogfooding-findings.md) (low). Builds
on [0214](0214-head-and-seo.md). No new dependency.

## Problem

Jobs, tasks and listeners build links for emails, and have no request to read the address from: only requests
see `site.url` (`@whippetHead`, accounts). The tracker read `SITE_URL` from the environment itself.

## Decision

- **`siteUrl(path)`** in `whippet-lang/app`, as 0870 proposed: the name says what it answers, like `localePath`,
  and `site.url` is its only input. It joins the path to `site.url` with the existing helper, so a base path in
  `site.url` is kept (`https://example.com/tracker` + `/a` is `https://example.com/tracker/a`).
- **Recorded at startup.** The plugin stores `site.url` (already checked and without its trailing slash) and
  whether it runs in production, on `globalThis` like the mailer, so a job on the same process reads it.
- **Without `site.url`:** in development and tests it answers `http://localhost:<PORT or 3000>`, which is where
  `whippet dev` listens by default; in production it throws an `Error` that names `site.url` and shows the option,
  since a link to localhost in a real email reaches nobody. Outside any app (a script that never started the
  plugin) it counts as development.
- The tracker's own helper is gone; its jobs and tasks import `siteUrl`. The job sample of the queues guide uses it.
- No request-aware variant: a page already has `page.url`, and the host of a request must not decide links in
  emails (accounts use `site.url` for the same reason).
