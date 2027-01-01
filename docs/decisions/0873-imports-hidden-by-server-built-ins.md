# 0873: An import hidden by a @server built-in is an error

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). Extends the name checks of [0171](0171-live-compiler.md). No syntax
change, no new dependency.

## Problem

Every translated page of the tracker imports `t` from `whippet-lang/i18n`. In a live component, the same import
compiles, and then every `{t("issues.title")}` fails `whippet check` with:

```text
error WHIP5001: This expression is not callable.
  Type 'Omit<JavaScriptTypeBuilder, "String" | "Transform"> & { String: ... } & { ...; }' has no call signatures.
```

`t` is a built-in of `@server` (Elysia's schema builder, for `state` and action parameters), and the built-ins are in
scope in the whole component, template included, so they hide an import of the same name. The message names neither
the import nor the fix. The i18n guide said only that `@route` loads use `translate`. The same holds for an import
named `ctx`, `fail`, `dispatch`, `redirect`, `errors` or `pending`.

## Decision

In a component with `@server`, an import whose local name is a built-in is WHIP2008, the code that already reports a
state, load or prop named like a built-in, at the `@import` line:

```text
error WHIP2008: The import `t` is hidden by the built-in `t` of `@server`, the schema builder.
  = help: Import `translate` from whippet-lang/i18n instead: it is the same function as its `t`.
```

Other names suggest `{ name as other }`. `import { t } from "elysia"` is left alone: it is the built-in itself.
Components without `@server`, and pages with `@route` (whose template sees the import), are unchanged.

The WHIP2008 page and the i18n guide say so.

## Alternatives

- **Let the import win in the template.** The template would then see two meanings of `t` in one file, and a
  `state draft: t.String()` next to `{t("key")}` would read as one thing while being two.
- **Rename the built-in.** `t` is Elysia's name for its builder, used in every schema of the docs and of server routes.
