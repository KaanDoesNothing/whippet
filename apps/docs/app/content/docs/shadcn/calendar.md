---
title: Calendar
description: "Calendar from the shadcn/ui port: a month of days with the keyboard of the WAI-ARIA date picker."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Calendar.whip
---

`Calendar` shows a month as a grid of days. Days are ISO strings such as `2026-12-31`, and names come from [whippet-lang/format](/guides/internationalization) in the page's locale.

::Sample(name="shadcn/Calendar")

::ShadcnDemo(label="Calendar example")
  ::Example

Add it to your app with `whippet ui add calendar`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `value` is bindable ([decision 0671](/contributing/decisions)); `min` and `max` disable the days outside them.
- Times are UTC, so the server and the browser agree on every day.

## Keyboard

| Key | Does |
| --- | ---- |
| Left, Right | Previous or next day. |
| Up, Down | Same day of the previous or next week. |
| Home, End | Start or end of the week. |
| Page Up, Page Down | Previous or next month; with Shift, year. |
| Enter, Space | Choose the day. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `id` | `string` | required | `id="due"` |
| `value` | `string \| null` | `null` | `bind:value={day}` |
| `min`, `max` | `string \| null` | `null` | `min="2026-01-01"` |
| `weekStartsOn` | `0` to `6` | `0` (Sunday) | `weekStartsOn={1}` |
| `locale` | `string \| null` | the page's | `locale="de"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
