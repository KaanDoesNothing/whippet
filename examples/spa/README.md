# SPA example

> **This is an experiment.** Whippet is built out of curiosity, to see what AI can do. Do not use it for anything
> that matters.

A small blog built with `whippet build --static --spa`: every page is a shell, and the posts come from a separate
API in the browser through `fetch` lines (decisions 0014 and 0500 to 0509).

```bash
bun run api                                   # the API on http://localhost:4319
bun run build                                 # dist/public, with a 200.html fallback
bunx serve --single dist/public               # any static host that falls back to 200.html
```

Set `WHIPPET_PUBLIC_API_BASE` while building to point the site at another API. The browser tests build the example
against an API on a free port and serve it under a strict Content Security Policy:
`bun test ./examples/spa/test/spa.e2e.ts`.
