# 0313: How the head is merged

**Status:** accepted, 2026-12-30. Part of [0011](0011-navigation-spa-effect.md).

Head elements are compared by a key: a stylesheet link by its resolved `href`, a `<style>` by its text, a script by
its resolved `src` (or its text when inline), anything else by its markup. `planHead` (unit tested) decides:

| Element                         | Only on the next page                                  | Only on the current page |
| ------------------------------- | ------------------------------------------------------ | ------------------------ |
| stylesheet link, `<style>`      | added **before** the swap and waited for (4 s at most) | removed after the swap   |
| script                          | recreated after the swap, so it runs                   | **kept**                 |
| `meta`, other `link`, `base`, … | added after the swap                                   | removed after the swap   |

Elements both pages have are left alone: not downloaded, parsed or run again. `document.title` is set from the
next page. Scripts are never removed: what ran cannot be undone, and the runtime must stay for components on later
pages. Waiting for new stylesheets before the swap keeps a page from showing unstyled; in development, styles are
inline `<style>` elements, which apply at once.

Not done: Turbo's `data-turbo-track="reload"` (a changed asset forces a full load). The build id covers Whippet's
own assets.
