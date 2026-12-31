# 0740: `defer()` in `@route` and `@await` blocks

**Status:** accepted, 2026-12-31. Item 2 of [0020](0020-next-wave.md). **New syntax.** Widens the brief's scope: its
"Not in version 1" list excludes async template blocks; [0013](0013-nuxt-parity-scope.md) widened the scope for Nuxt
parity with the user's approval, and 0020 (the user left the choice to Claude) asks for streaming, which needs a way
to say which part of a page may arrive late. This record lists exactly what is added.

## What is added

1. **`defer(value)`**, a built-in of `@route` next to `redirect()` and `notFound()`. No new `@route` syntax: a load
   is still `load name = expression`, and `load posts = defer(slowPosts())` starts the work without waiting for it.
   The load's value is a `Deferred<T>` (exported as a type from `whippet-lang`, with `defer` and `isDeferred` for
   hand-written `render()` calls). Later loads run at once; they see the `Deferred`, not the posts.
2. **`@await`**, a markup directive with two optional branches, in this order:

   ```pug
   @await posts
     ul
       @for post in posts key post.id
         li {post.title}
   @pending
     p Loading posts…
   @catch error
     p Posts are unavailable.
   ```

   - `@await name` shows the loaded value under the same name inside the block (the content is a closure whose
     parameter shadows the `Deferred`). `@await expression as name` names it when the value is not a plain name,
     such as `@await page.posts as posts`.
   - `@pending` shows while the value loads, on a streamed page only (0741). Without it nothing shows meanwhile.
   - `@catch` or `@catch error` shows when the value fails; `error` is `unknown`. Without `@catch`, a failure shows
     a short `role="alert"` paragraph and is logged; the rest of the page is unaffected.
   - `@await` accepts any value: a `Deferred`, a promise (streamed like a `Deferred`) or a plain value (rendered
     at once). So a component can take a `Deferred<T>` prop and `@await` it.

3. **Load names.** `defer` joins `params` and `query` as names a load may not take (WHIP2008). So do `ctx`, `t`,
   `redirect` and `notFound`: they are parameters of the compiled `load`, so a load with one of these names failed
   with a JavaScript syntax error before; now it is a compile error with the usual message.

## Errors

- WHIP2010 `@await` with no value; WHIP2006 a value that is not a plain name without `as`, or `as` without one plain
  name; WHIP2011 `@catch` with more than a name; WHIP2007 `@pending` or `@catch` without an `@await` before it.
- **WHIP3032** (new): `@await` in a live component. A live component renders again after every action and sends the
  whole result, so nothing can arrive later; its `@server` loads already run before it renders.
- WHIP3026 (existing) now covers `@await` in a block that renders in the browser.

## Why this shape

- **Least new syntax.** `defer()` is a function, so `@route` keeps one line form, the formatter, ESLint and the shadow
  TypeScript keep their load handling, and the type comes from the function. A `defer load` keyword would have
  needed a new line kind in four tools.
- **`@await` mirrors `@for`/`@empty` and `@if`/`@else`**: a block with following branches at the same indentation.
  Svelte's `{#await}{:then}{:catch}` was the model; `then` is the block itself because the loaded content is the
  common case. `@pending` is the name the task used; `pending(action)` in live components is a function, never a
  directive, so they do not collide.
- **Errors stay inside the block.** Once the shell is sent, the status line is gone; a failure cannot become a 500 or
  a redirect. So `notFound()` and `redirect()` in a deferred load are failures like any other, the same whether the
  page streams or not, so a prerendered page looks like a streamed one.

## Tooling

The parser, analysis, code generation, shadow TypeScript (`$$awaited` unwraps a `Deferred` or a promise), the ESLint
virtual module (`WhipAwait` node), the Prettier plugin, the language server's prose detection and the icon and
Markdown walkers all know the node.
