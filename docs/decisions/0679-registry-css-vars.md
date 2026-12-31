# 0679: `cssVars` and `css` of registry items

**Status:** accepted, 2026-12-31. Extends `whippet ui add` (0662) and registries (0663); closes the registry item of
[0669](0669-shadcn-port-gaps.md).

shadcn/ui's registry items carry `cssVars` (`theme`, `light`, `dark`) and `css` (nested rules), which its CLI merges
into the app's stylesheet. `whippet ui add` now does the same, into the stylesheet named by `tailwind.css` in
`whippet-ui.json`:

- A variable goes into the existing `@theme inline`, `:root` or `.dark` block, or a new one at the end. A variable the
  block already declares is left alone: the app's theme wins. Rules are appended once; running `add` again changes
  nothing.
- Values from a registry are data: names must be plain identifiers, and names, selectors and values may not contain
  `{`, `}`, `;`, `<`, `>`, backslashes or comments, so a remote item cannot close a block and add its own rules. An
  item that breaks this is refused like any malformed item.
- The built-in `chart` and `sidebar` items carry their variables, so `whippet ui add sidebar` works in an app whose
  theme predates them. `examples/shadcn`'s stylesheet shows the result (the sidebar colors in `@theme inline`).
