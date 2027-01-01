# Contributing

Whippet is an experiment in building a language and framework with an AI coding agent. Issues and discussion are
welcome: bug reports, design critique, and places where the docs or error messages are unclear are the most
useful. Pull requests are welcome too, but expect the design to keep moving while the milestones are being built.

## How the project is worked on

- [docs/brief.md](docs/brief.md) is the design brief and the source of truth for syntax and behavior.
- Work happens one milestone at a time, each with a plan in [docs/plans](docs/plans) and acceptance checks that
  must pass before the next starts.
- Any design choice the brief leaves open, any change to it, and every new dependency gets a short record in
  [docs/decisions](docs/decisions) (`NNNN-title.md`: status, context, decision, consequences). The syntax is never
  changed quietly to make a test pass.
- [CLAUDE.md](CLAUDE.md) lists the commands, layout and rules that the agent, and anyone else, follows.

## Before you open a pull request

```bash
bun install
bunx playwright install chromium   # once, for the docs accessibility check
bun run check                       # must pass with no warnings
```

`bun run check` runs the browser tests (`bun run e2e`) in Chromium. CI also runs them in Firefox and WebKit
(Safari's engine). To run them in another browser locally, install it once and set `WHIPPET_E2E_BROWSER`:

```bash
bunx playwright install firefox webkit
WHIPPET_E2E_BROWSER=firefox bun run e2e   # or webkit; chromium is the default
```

- Strict TypeScript: no `any`, no `@ts-ignore`, and every `as` assertion has a comment giving the reason.
- Small single-purpose modules and plain functions. Comments explain why, not what. Public exports have TSDoc
  with an example.
- Every compiler error has a stable `WHIPnnnn` code, an exact position, a code frame, a suggestion where possible
  and a page in the docs (`apps/docs/lib/errors.ts`).
- Tests for every change. The compiler and server stay at 95% line coverage or more.
- Docs are part of the change: a feature is not finished until its page is.

## Reporting a bug

Include the `.whip` source, the full error output or the HTML you got, what you expected, and your Bun version
(`bun --version`). For security issues, see [SECURITY.md](SECURITY.md) instead.
