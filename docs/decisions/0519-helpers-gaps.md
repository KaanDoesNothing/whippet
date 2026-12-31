# 0519: Gaps and questions after the helpers

**Status:** open, 2026-12-30. For the lead's review of [0510](0510-emoji.md) to [0518](0518-helpers-example-and-tests.md).

## To decide

1. **Emoji labels** are the Unicode description, not the shortcode that 0015's example shows (0510).
2. **`data-shortcut`** is a new author-facing attribute (0516). It needs the lead's yes, as new template features do.
3. **Runtime budget.** `browser runtime (gzip)` measured 12,854 bytes against the 10,412 of the baseline with the
   client-rendering work of the same milestone in the tree; this work adds about 0.2 kB of it (`mod`, the typing
   rule, the clock). The baseline was not raised here.
4. **Browser-safe imports** (0511) let any export of `whippet-lang/client` run in browser code, `setColorMode` and
   `publicConfig` included. That is intended, but it widens 0465's "assigning a field is the API".

## Known gaps

- `@markdown` blocks in templates do not convert shortcodes; only `.md` files do.
- WHIP3030 scans code with a regular expression, so `"emoji.foo"` inside a string literal is checked too.
- Elements with `data-shortcut` that a live update inserts get `aria-keyshortcuts` only after a load or a swap.
- The UI scripts are not written by `whippet build`; a static (prerendered) site without a server would need them
  copied, which `writeExtrasFiles` does not do yet.
- The toast region's position is fixed (bottom right); there is no option.
- Default words exist for seven languages; others need the options on each call.
