---
title: Layouts
description: _layout.whip, @children, nesting, protecting a folder, and the order in which layouts run.
imports:
  Sample: ../../../components/Sample.whip
  Snippet: ../../../components/Snippet.whip
---

A file named `_layout.whip` wraps every page in its folder and in the folders below it. The page goes where the layout writes `@children`. Layouts nest: `app/pages/_layout.whip` wraps `app/pages/admin/_layout.whip`, which wraps `app/pages/admin/users.whip`.

The top layout usually holds the document: `@doctype`, `head` and the navigation. This is the one in `examples/site`:

::Snippet(file="examples/site/app/pages/_layout.whip")

Its `@route` reads the session, so every page shows who is signed in without loading it itself.

## How it works

### Order of work

1. Every `@route` runs first: the outermost layout, then each layout inward, then the page. A redirect or `notFound()` anywhere stops the request there, before later loads run.
2. The page renders.
3. Each layout renders around the result, innermost first.

So nothing is rendered for a request that ends in a redirect or a 404, and a signed-in layout redirects before the page queries anything.

### Not-found pages and layouts

A `404.whip` is rendered inside the layouts of its folder, with its own `@route` and empty `params`. If one of those layouts redirects (a signed-in area), the redirect is honoured. If the `404.whip` itself calls `notFound()`, a short built-in page is used, so it can never loop.

## Options

### Layouts get one prop: page

A page is rendered without props, and each layout gets exactly one, `page`: the page's title, URL path, and a Markdown page's frontmatter and headings. A `.whip` page sets its title with a `@route` load named `title`. See [Markdown and content](/guides/markdown) for a layout that fills `<title>` from it. A layout that needs other data loads it in its own `@route`, which runs for the same request with the same `params`, `query` and `ctx`. That keeps pages and layouts independent: a page never has to pass its layout anything, and a layout works for every page below it.

A layout's `params` schema may describe only the parameters it uses. Extra properties are allowed, so `[org]/_layout.whip` can read `params.org` while the page below also reads `params.id`.

## Security

### Protecting a folder

Because a layout runs before the pages below it, it is the place for a check that every page in a folder needs:

::Sample(name="framework/app/pages/admin/_layout")

Every page under `admin/`, such as this one, is now for admins only, and cannot forget the check:

::Sample(name="framework/app/pages/admin/index")

`requireRole` loads the current role through `currentRole` on every request, so a demotion takes effect on the next click. See [sessions and sign-in](/guides/sessions).

## Limits

- A layout receives only `page`; a page cannot pass it anything else.
- Server routes under `app/api` have no layouts, so a folder check in a layout does not cover them; use [middleware](/guides/middleware) for those.
