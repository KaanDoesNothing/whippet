---
title: Combobox
description: "Combobox from whippet-lang/ui: a text field with a list that filters as you type, from options or from a server route."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Combobox.whip
---

`Combobox` is a text field with a list of suggestions that narrows as you type. The list comes from `options`, or from a route of your app with `source`. The chosen value is submitted with the form and sent as a `comboboxchange` event.

::Sample(name="ui/Combobox")

::Demo(label="Combobox example")
  ::Example

## How it works

- It follows the [WAI-ARIA combobox pattern](https://www.w3.org/WAI/ARIA/apg/patterns/combobox/) with a list: focus stays in the field, and the active option is announced through `aria-activedescendant`. A status says how many results there are.
- With `options`, typing keeps the options whose label contains the text, ignoring case.
- With `source`, typing waits 200 ms, then fetches `source?q=<text>` from the same origin. The route answers with JSON `[{ "value": "...", "label": "..." }]`; an answer that arrives after a newer one is dropped. A [server route](/guides/server-routes) is enough:

  `export function GET({ url }: ApiContext) { return search(url.searchParams.get("q") ?? ""); }`

- With `name`, a hidden field submits the chosen value, so the combobox works in plain forms and in `defineForm` forms.

## Keyboard

| Key                 | Does                                                                  |
| ------------------- | --------------------------------------------------------------------- |
| Down and Up arrows  | Open the list, then move through the options, wrapping.               |
| Alt + Down          | Opens the list without moving.                                        |
| Enter               | Chooses the active option.                                            |
| Escape              | Closes the list; when it is closed, clears the field.                 |

## Options

| Prop          | Type                                          | Default  | Example                          |
| ------------- | --------------------------------------------- | -------- | -------------------------------- |
| `id`          | `string`                                      | required | `id="country"`                   |
| `label`       | `string`                                      | required | `label="Country"`                |
| `name`        | `string \| null`                              | `null`   | `name="country"`                 |
| `options`     | `readonly { value: string, label: string }[]` | `[]`     | `options={countries}`            |
| `source`      | `string \| null`                              | `null`   | `source="/api/countries"`        |
| `value`       | `string`                                      | `""`     | `value="se"`                     |
| `placeholder` | `string \| null`                              | `null`   | `placeholder="Start typing"`     |
| `limit`       | `number`                                      | `50`     | `limit={8}`                      |

## Security

`source` must be a path of your own app: the page's Content Security Policy (`connect-src`) decides which origins the browser may fetch. Labels are written as text, never as HTML.

## Limits

- At most `limit` options show at once; the page renders that many hidden slots.
- One value at a time; there is no multi-select.
