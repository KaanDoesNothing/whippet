# Whippet

**Lean templates. Live by default.** An indentation-based template language for [Bun](https://bun.sh) and
[Elysia](https://elysiajs.com).

> [!WARNING]
> **This is an experiment.** Whippet was made out of curiosity, to see what AI can do. The design, the compiler,
> the tests and the docs are written with [Claude Code](https://claude.com/claude-code), with a person reviewing
> each milestone. It is unfinished, unpublished and not for production use. Expect breaking changes.

```pug
@props
  name: string = "world"

h1 Hello {name}
p.greeting(title="A greeting for {name}") Welcome to Whippet.
```

renders

```html
<h1>Hello world</h1>
<p class="greeting" title="A greeting for world">Welcome to Whippet.</p>
```

## Status

Milestones 1–3 of 9 are built: the lexer and parser, static HTML output, context-aware escaping, diagnostics
with codes and code frames, the Bun loader and Elysia's `render`; then `whippet check` and typed props, the ESLint
plugin, the formatter (`whippet fmt`) and syntax highlighting; then the framework core: file routes under
`app/pages` with `@route`, nested layouts, `whippet.config.ts`, encrypted sessions and sign-in helpers,
cross-site request checks, and `whippet dev`, `build` and `start`. Markdown and styles, live server state and
client state arrive in later milestones; see [docs/plans](docs/plans) and [docs/decisions](docs/decisions),
especially [0004](docs/decisions/0004-full-framework-scope.md).

## Try it

You need Bun 1.4.5 or later. Packages are not published, so work from a checkout:

```bash
bun install
bun run docs:dev     # the docs site, written in Whippet, at http://localhost:4321
```

The admin example in `examples/admin` is the language's acceptance test. `examples/site` is a fresh Whippet project with
sign-in (`bun run dev` in its folder, with `WHIPPET_SECRET` set to 32 or more random characters), and
`examples/dropin` an existing Elysia app that mounts the same pages.

## Development

```bash
bun run check        # everything CI runs: format, lint, types, tests, build, benchmarks, docs
bun run test         # bun test
bun run lint         # ESLint (strictTypeChecked + stylisticTypeChecked), no warnings allowed
bun run format       # Prettier
bun run bench        # compile time and render throughput against bench/baseline.json
bun run docs:build   # build the docs into apps/docs/dist
```

`CLAUDE.md` has the layout and rules. Each design decision and each dependency has a record in `docs/decisions`.

## License

[MIT](LICENSE)
