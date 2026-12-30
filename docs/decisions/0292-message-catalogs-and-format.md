# 0292: Message catalogs and ICU-lite messages

**Status:** accepted, 2026-12-30. Part of [0290](0290-i18n-config.md).

## Catalogs

One file per locale in the messages directory: `en.json`, or `en.ts` / `en.js` with a default export, a nested object
of strings. Keys are dotted paths (`nav.about`), so a key may not contain `.` or be empty.

- Imported, not read, on the first request in that locale, and kept for the process. Importing lets a `.ts` catalog
  compute messages and lets `whippet build` bundle catalogs like templates (`localeFiles` adds the files of
  `app/locales` that are named like a locale tag, so a `types.ts` next to them is left out). `whippet dev` already
  restarts on `.json` changes.
- Every message is parsed when its catalog loads, so a broken message fails the first request that needs the
  catalog, naming the file and the key. A failed load is retried on the next request.
- A locale without a catalog file uses the default locale's messages. A key missing in the locale falls back to the
  default locale's message (formatted with the default locale's plural rules); a key missing in both is returned as
  it is, visible on the page. Nothing is logged per request.

## Message format

A subset of ICU MessageFormat, enough for real sites and small enough to implement here without a dependency:

- `{name}` interpolates a parameter. A number is formatted with `Intl.NumberFormat(locale)`. A missing parameter is
  written as `{name}`, so the mistake is visible.
- `{count, plural, =0 {...} one {...} other {...}}` chooses by an exact value first, then by
  `Intl.PluralRules(locale)` (`zero`, `one`, `two`, `few`, `many`, `other`); `#` inside it is the formatted number.
- `{kind, select, a {...} other {...}}` chooses by string value.
- `other` is required in both. Options nest.
- Quoting as in ICU: two apostrophes are one; an apostrophe before `{`, `}` (or `#` in a plural) starts literal text
  up to the next apostrophe. A lone apostrophe, as in `Don't`, is kept.

Not done: the `number`, `date` and `time` argument styles, `selectordinal`, and plural `offset`. `Intl` covers them in
code, for example `new Intl.DateTimeFormat(locale())`.

## Escaping

`t()` returns plain text, and templates escape it like any other value (`{t("x")}`), so a message or a parameter that
contains `<` is shown, not parsed. Messages hold no HTML; markup stays in the template around them.
