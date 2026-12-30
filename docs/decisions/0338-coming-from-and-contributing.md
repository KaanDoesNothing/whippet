# 0338: "Coming from" and contributing pages

**Status:** accepted, 2026-12-30

## Coming from

Four pages: Pug, Livewire, Vue and htmx. Each shows the same small thing in both, a table of what maps to what,
what is different, and a section on what the other tool does that Whippet does not (maturity, ecosystem, runtimes,
features such as uploads, polling, push, client-side apps). Comparisons say what each tool is good at; none claims
Whippet is better.

- The Whippet side is a checked sample under `src/samples/coming-from`. The other language is a Markdown fence and is
  **not checked**; each page says so. The rule "every sample is compiled and tested" applies to Whippet code.
- Shiki now loads `pug`, `vue` and `php` (bundled with Shiki, so no new dependency). `pug` fences already mean
  Whippet on this site (decision 0042), so real Pug is fenced as `jade`, which Shiki maps to its Pug grammar.

## Contributing

- **Architecture**: the repository, then a template's path through lexer, parser, `ts.ts`, analysis, code
  generation, the server runtime, the plugin and the browser runtime.
- **Adding a syntax feature**: decision record first, then tree, parser (with recovery and the fuzz test), error
  codes with their checked pages, analysis and codegen, shadow types, formatter, ESLint, grammar, docs.
- **Decision records**: how to write one, and every record, read from `docs/decisions` at build time
  (`lib/decisions.ts`), so the list cannot go stale. A record without a `# NNNN: Title` line fails the build.
