# 0016: UI components, app helpers, email and feature flags

**Status:** accepted, 2026-12-30. The user asked for more quality-of-life features and left the choice to Claude
("do what you think fits the project best"). Chosen for the most value to real apps, the kind of thing a Nuxt app
pulls in through Nuxt UI and community modules:

1. **UI components** (`whippet-lang/ui`): accessible, animated, themeable `.whip` components with no runtime
   dependency: tabs, accordion, dropdown menu, combobox, tooltip, popover, dialog and drawer wrappers, a data
   table (sorting, filtering, paging, selection on live components), a command palette (Ctrl/Cmd+K) built on the
   shortcuts helper (0015), and skeleton placeholders driven by `pending` and `fetch` states. Styling through CSS
   custom properties and plain class names that work with or without Tailwind.
2. **App helpers:** optimistic updates for actions with rollback; undo for destructive actions through toasts;
   load more and infinite scroll; autosaved form drafts in the browser; polling (`refresh every 30s` as a `@server`
   line, recorded as syntax); an offline indicator with a queue that sends actions when the connection returns.
3. **Email templates** (`whippet-lang/email`): emails written as `.whip` files, rendered to HTML with inlined
   styles plus a plain-text version, a preview in DevTools, and a small transport interface (SMTP through Bun's
   sockets, or an HTTP provider), with a test transport for unit tests.
4. **Feature flags** (`whippet-lang/flags`): flags defined in config, rolled out per user or percentage with stable
   bucketing, stored in the storage layer (0400), available as `ctx.flags` and in templates, with a DevTools tab.

Not chosen for now: confetti, QR codes, favicon badges and page-view counting; they can come later as modules.

**Addition (same day):** the user asked for easy mail sending. Email gets a one-line config (an SMTP URL or a named
HTTP provider with an API key from runtime config), one `sendEmail(Template, props, { to })` call that works from
actions, API routes, tasks and forms, an automatic test transport in tests, a dev outbox that never sends unless
configured, and retries for transient failures.
