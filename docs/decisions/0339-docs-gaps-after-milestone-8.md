# 0339: Docs gaps left after milestone 8

**Status:** open, 2026-12-30

What the brief's documentation list asks for that is not done, with what exists meanwhile.

1. **Cookbook recipes.** The cookbook has the admin tour. "Complete recipes" beyond it (file uploads, pagination
   with URLs, infinite lists, dark mode toggle with a store) do not exist; several need features that do not exist
   either (uploads, URL-bound state).
2. **`@example` on every public export.** The API reference lists about 35 exports without one, mostly types. The
   generator fails on missing TSDoc but not yet on a missing example; turning that on needs the examples written
   first, in packages other workstreams own.
3. **Testing samples are type-checked, not run.** See 0334. Making `src/samples/framework` runnable (a `public/`
   folder, a schema for its SQLite file) would let `bun test` run them.
4. **Foreign code on "Coming from" pages is not checked.** Checking Pug, Vue or Blade would need those toolchains;
   not worth a dependency each.
5. **The playground is not hosted.** It runs locally only. Hosting it needs a deployment decision, which the
   project rules reserve for the user.
6. **Components used only from Markdown** are not in a page's client bundle (0336, item 7 of 0283).
