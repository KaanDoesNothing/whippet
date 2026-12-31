---
title: Formatting
description: "relativeTime, date, number, currency, list and bytes from whippet-lang/format: the page's locale, the same text on the server and in the browser."
imports:
  Snippet: ../../../components/Snippet.whip
---

`whippet-lang/format` formats dates, numbers, money, lists and sizes with `Intl`, in the page's locale. The same call gives the same text on the server and in the browser, so a value that browser code computes again does not change when the page loads. `relativeTime` with the `clock` store keeps "5 minutes ago" up to date.

::Snippet(file="examples/helpers/app/components/Formats.whip")

## How it works

- **The locale.** On the server, the request's locale when the app has `i18n` (see [Internationalization](/guides/internationalization)); in the browser, the `lang` of `<html>`; `"en"` without either. With the layout's `html(lang={page.locale ?? "en"})` both sides agree. Every function also takes `{ locale }`.
- **Time zones.** `date` formats in UTC unless you pass `timeZone`, because the server's zone and the visitor's differ.
- **In browser code.** The functions work in handlers and in text that uses client state: the page's client bundle imports them as the template does.
- **Live relative times.** Name the `clock` store from `whippet-lang/client` in `@client` and pass `clock.now`. The browser sets `clock.now` every second while the tab is visible, with one timer for the whole page. On the server `clock.now` is `null`, which means "now".

::Snippet(file="examples/helpers/app/components/Notes.whip")

## Options

| Function                         | Options                                                       | Example                                    |
| -------------------------------- | ------------------------------------------------------------- | ------------------------------------------ |
| `relativeTime(value, options)`   | `now`, `numeric` (`"auto"`), `style`, `locale`                | `relativeTime(post.created)` "3 hours ago" |
| `date(value, options)`           | `Intl.DateTimeFormat` options, `timeZone` (`"UTC"`), `locale` | `date(d, { dateStyle: "long" })`           |
| `number(value, options)`         | `Intl.NumberFormat` options, `locale`                         | `number(0.25, { style: "percent" })` "25%" |
| `currency(value, code, options)` | `Intl.NumberFormat` options, `locale`                         | `currency(19.9, "EUR")` "€19.90"           |
| `list(items, options)`           | `type` (`"conjunction"`), `style`, `locale`                   | `list(["Ada", "Grace"])` "Ada and Grace"   |
| `bytes(value, options)`          | `maximumFractionDigits` (`1`), `unitDisplay`, `locale`        | `bytes(1_500_000)` "1.5 MB"                |

`value` is a `Date`, a timestamp in milliseconds or an ISO string for `relativeTime` and `date`. Without options, `date` uses `dateStyle: "medium"`.

## Limits

- Bun and each browser bring their own copy of the Unicode locale data. For the same version the text is the same; an older browser may differ in details such as spaces.
- `bytes` counts 1000 bytes to the kilobyte, as `Intl` units do.
- `relativeTime` rounds in the largest unit that fits: 90 seconds is "1 minute ago".
