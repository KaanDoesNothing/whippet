# 0297: Typed message keys

**Status:** accepted, 2026-12-30. Part of [0290](0290-i18n-config.md).

## The problem

`t("nav.abuot")` should fail `whippet check`, in the editor and in `tsc`, rather than render `nav.abuot`.

## Options

1. **Generate a declaration** from the default catalog into `.whippet/types` (0051) on `whippet check` and
   `whippet types`. It needs a generator, a place in the watcher and a rule for `.ts` catalogs, and the generated
   file goes stale between runs.
2. **A module augmentation** that points at the default catalog's own type. TypeScript already types JSON imports
   (`module: "preserve"` turns on `resolveJsonModule`) and `.ts` catalogs, so nothing has to be generated.

## Decision

Option 2, the way `Context` and `Session` are typed (0030). `whippet-lang/i18n` exports an empty interface
`Register`, and an app registers its default catalog once:

```ts
// app/i18n.ts
import type en from "./locales/en.json";

declare module "whippet-lang/i18n" {
  interface Register {
    messages: typeof en;
  }
}
```

`MessageKey` is then the union of the dotted paths of the catalog's string leaves, and `t(key: MessageKey, ...)`
rejects anything else. Without the augmentation `MessageKey` is `string`. The file must be part of the project's
TypeScript program, as everything under `app/` is with the starter's `tsconfig.json`.

Other locales are not checked against the default: a missing key falls back at runtime (0292). Parameters are typed
as `Record<string, string | number>`, not per message: a JSON import types each message as `string`, not as a
literal, so the placeholders cannot be read from the type.
