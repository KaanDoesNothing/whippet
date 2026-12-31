# 0460: Built-in extras: one opt-in key each, wired through one module

**Status:** accepted, 2026-12-30. Item 5 of [0013](0013-nuxt-parity-scope.md): self-hosted fonts, icons, color mode,
Open Graph images and `robots.txt`.

## What Nuxt does, and what Whippet takes

| Nuxt module     | What it does                                                                | Whippet                                                                   |
| --------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Nuxt Fonts      | resolves families from providers, downloads, `@font-face`, fallback metrics | `fonts` (0461, 0462): Google Fonts and local files, same approach         |
| Nuxt Icon       | `<Icon name="…">`, Iconify sets, server bundle or client fetch              | `Icon` from `whippet-lang/icons` (0463): build time only, no client fetch |
| Nuxt Color Mode | `$colorMode`, inline head script, class on `<html>`                         | `colorMode` (0464, 0465): an external blocking script instead of inline   |
| Nuxt OG Image   | Satori or Chromium renders Vue components to PNG                            | `og` (0466, 0467): a `.whip` template renders SVG, resvg makes the PNG    |
| nuxt-robots     | `robots.txt`, `X-Robots-Tag`, non-production blocked                        | `site.robots` (0468): the same defaults                                   |

## Configuration

Each extra is off until its key is set, as `docs/conventions.md` requires: `fonts`, `colorMode` (`true` or an
object), `og`, and `robots` inside the existing `site` group, next to `sitemap`. Icons need no key: importing `Icon`
is the opt-in.

## Wiring

`src/extras.ts` creates the server parts from the options (checking every option at startup, `whippet: <key>: ...`
errors) and gives the Elysia plugin three things: a head function, one request handler, and the `robots.txt`
settings. The head function shares the per-page head slot with navigation and the public runtime config, so
`server/head.ts` did not change. Prerendering asks it for the files a static site needs (0467, 0468).
