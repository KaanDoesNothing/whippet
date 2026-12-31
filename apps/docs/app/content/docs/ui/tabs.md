---
title: Tabs
description: "Tabs and TabPanel from whippet-lang/ui: the WAI-ARIA tabs pattern, with the right panel rendered on the server and arrow keys in the browser."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Tabs.whip
---

`Tabs` shows one panel at a time under a row of tabs. The server renders the selected tab and its panel, so the page is right before any script runs; in the browser, a click or the arrow keys switch panels without a request.

::Sample(name="ui/Tabs")

::Demo(label="Tabs example")
  ::Example

## How it works

- `tabs` lists the tabs in order. Each panel is a `TabPanel` call inside `Tabs`, in the same order, with `tabs` set to the id of the `Tabs` and `id` to its tab's id. The ids of the tabs and panels are built from both, so several tab sets can share a page.
- Only the tab row has browser state. The panels hold your own content, which keeps its own handlers and live components; the panel that shows follows the selected tab through the stylesheet.
- Activation is automatic, as the [WAI-ARIA tabs pattern](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/) recommends when panels are already on the page: moving to a tab shows its panel.

## Keyboard

| Key                       | Does                                            |
| ------------------------- | ----------------------------------------------- |
| Tab                       | Moves into the tab row, to the selected tab, then into the panel. |
| Right and Left arrows     | Next and previous tab, wrapping. Reversed in right-to-left text. |
| Down and Up arrows        | The same, for `vertical` tabs.                  |
| Home, End                 | First and last tab.                             |

## Options

`Tabs`:

| Prop       | Type                                  | Default       | Example                                     |
| ---------- | ------------------------------------- | ------------- | ------------------------------------------- |
| `id`       | `string`                              | required      | `id="plan"`                                 |
| `label`    | `string`                              | required      | `label="Plan"` (the tab row's name)         |
| `tabs`     | `readonly { id: string, label: string }[]` | required | `tabs={[{ id: "monthly", label: "Monthly" }]}` |
| `selected` | `string \| null`                      | the first tab | `selected="yearly"`                         |
| `vertical` | `boolean`                             | `false`       | `vertical={true}`                           |

`TabPanel`: `tabs` (the id of its `Tabs`) and `id` (its tab's id), both `string` and required.

## Limits

- Up to twelve tabs: the stylesheet has a rule per position.
- Panels must be direct `TabPanel` calls in the order of `tabs`.
