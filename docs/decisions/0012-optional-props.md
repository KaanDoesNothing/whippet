# 0012: No `?` on props

**Status:** accepted, 2026-12-30

TypeScript writes optional parameters as `name?: Type`. The brief's `@props` only shows `name: Type` and
`name: Type = default`, and `Prop` in the AST has no optional flag.

**Decision:** a prop is optional exactly when it has a default value. `href?: string` in `@props` is an error
(WHIP2008) that suggests `href: string | null = null`. This keeps one way to say "optional" and keeps the
default visible where the prop is declared. `@component Name(label: string, href?: string)` is different: its
parameter list is plain TypeScript and accepts `?`.
