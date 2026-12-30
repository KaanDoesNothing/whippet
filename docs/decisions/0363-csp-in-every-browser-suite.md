# 0363: Every browser suite runs under a policy without unsafe-eval

**Status:** accepted, 2026-12-30. Milestone 9's done-when: "the same browser tests pass under a CSP without
`unsafe-eval`, with no template changes."

Before this milestone the todo (runtime, client, islands), navigation, animations and playground suites already ran
under such a policy (Alpine was bundled but never started, so nothing evaluated strings). Added now, without
changing any template, page or the brief's `server.ts`:

- **Admin** (`examples/admin/test/admin.e2e.ts`): every context adds `default-src 'self'; script-src 'self';
style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'` to the example's GET documents on the way
  to the browser (`context.route` with `route.fetch({ maxRedirects: 0 })`, so redirects pass as they are; posts are
  not intercepted). Styles allow `unsafe-inline` because development inlines component styles (0152), as in the
  todo example. Any CSP report in the console fails the test, and one more test proves the policy is enforced: the
  header is there and an inline script is refused.
- **Docs walkthrough** (`apps/docs/test/one-click.e2e.ts`): the same, as a static host's header would send it. The
  highlighter's `style` attributes need `unsafe-inline` for styles.
- **Tutorial** (`apps/docs/test/tutorial.e2e.ts`): the built app runs under `script-src 'self'; style-src 'self'`
  with no `unsafe-*` at all.

The brief's note that Alpine's standard build needs `unsafe-eval` no longer describes Whippet, which has no Alpine.
The security page and the CSP guide now say plainly that `script-src 'self'` is enough for everything Whippet runs
in the browser, and list the suites that prove it. Compiled output did not change.
