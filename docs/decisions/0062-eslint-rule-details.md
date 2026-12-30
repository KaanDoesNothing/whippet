# 0062: Details of the first ESLint rules

**Status:** accepted, 2026-12-30

## Decision

Levels are the brief's table. Each rule's `meta.docs.recommended` holds its level as a string (`"error"`,
`"warn"` or `"off"`; ESLint lets plugins use this field freely), and `configs.recommended` is built from it, so
the docs build the rule table from `rules` alone.

| Rule                      | Level | Fix        | Behavior                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | ----- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `no-raw-html`             | error | no         | Passes when a `//` comment ends on the line directly above `@html`, or a comment is inside its expression. ESLint directive comments (`eslint-disable...`) do not count as explanations.                                                                                                                                                 |
| `require-guard`           | warn  | no         | Reports each action of an `@server` without `guard`, at the action name.                                                                                                                                                                                                                                                                 |
| `no-sensitive-state`      | error | no         | See decision 0063. Names are split into words (`resetToken`, `API_KEY`), so `tokenizer` or `secretary` pass.                                                                                                                                                                                                                             |
| `no-unused-state`         | error | no         | State and loads with no read reference, actions with no call outside their own body, from the scope manager.                                                                                                                                                                                                                             |
| `no-large-state`          | warn  | suggestion | `@server` state without a `t.` schema whose value is a call to a function named `list*`, `query*`, `fetch*`, `search*`, `select*`, `findAll*`, `findMany*` or `all*` (optionally awaited, optionally a method). Schema-backed state is meant to be edited, so it passes. The suggestion rewrites the declaration to `load name = value`. |
| `valid-key`               | error | no         | Reports every read of the `@for` index inside the `key` expression, including `` `${item.kind}-${index}` ``. Property names such as `item.index` pass.                                                                                                                                                                                   |
| `no-duplicate-attributes` | error | yes        | Same keys as the compiler's WHIP3001 (case-insensitive HTML names, `.class` toggles, `style:` properties, the `#id` shorthand), plus `bind:` and `on:` with the same modifiers. Component props compare case-sensitively. The fix removes the later attribute with the space before it; it is not offered when that would leave `()`.    |
| `button-has-type`         | error | suggestion | A `button` without `type` and without a spread. Two suggestions: `type="button"` and `type="submit"`.                                                                                                                                                                                                                                    |
| `img-has-alt`             | error | no         | An `img` without `alt` and without a spread. `alt=""` passes.                                                                                                                                                                                                                                                                            |
| `label-has-control`       | error | no         | A `label` without `for`, a spread, or a descendant `input`, `select`, `textarea`, `button`, `meter`, `output` or `progress`. A component call, `@children`, `@render` or `@html` inside it passes: the rule cannot see that content.                                                                                                     |
| `prefer-class-shorthand`  | off   | yes        | A static `class="a b"` whose names are all valid shorthand (`[\w-]+`). The fix moves them to `.a.b`; classes such as `md:flex` stay attributes.                                                                                                                                                                                          |

`require-guard`, `no-unused-state` and `no-large-state` are listed for milestone 8; they were cheap once the
parser existed, so they ship now with tests.

Template rules report on the element head (`tag.class#id`) rather than the whole element, so an editor does not
underline its children.
