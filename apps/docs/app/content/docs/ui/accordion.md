---
title: Accordion
description: "Accordion and AccordionItem from whippet-lang/ui: headings with buttons that show and hide their sections, one or several open."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Accordion.whip
---

`Accordion` stacks sections under headings. Each heading holds a button that shows or hides its section; with `single`, opening one closes the others.

::Sample(name="ui/Accordion")

::Demo(label="Accordion example")
  ::Example

## How it works

- Each `AccordionItem` is a heading (level `level`) with a button and a region labelled by it, as in the [WAI-ARIA accordion pattern](https://www.w3.org/WAI/ARIA/apg/patterns/accordion/). `aria-expanded` on the button says whether the region is shown.
- The server renders open items open. Only the heading has browser state; the section is your content and keeps its own handlers and live components.
- The section's height animates when it opens and closes, and does not under reduced motion.

## Keyboard

| Key                 | Does                                    |
| ------------------- | --------------------------------------- |
| Enter, Space        | Opens or closes the focused section.    |
| Down and Up arrows  | Next and previous heading, wrapping.    |
| Home, End           | First and last heading.                 |

## Options

`Accordion`:

| Prop     | Type      | Default  | Example         |
| -------- | --------- | -------- | --------------- |
| `id`     | `string`  | required | `id="faq"`      |
| `single` | `boolean` | `false`  | `single={true}` |

`AccordionItem`:

| Prop    | Type      | Default  | Example                 |
| ------- | --------- | -------- | ----------------------- |
| `id`    | `string`  | required | `id="faq-shipping"`     |
| `title` | `string`  | required | `title="Shipping"`      |
| `open`  | `boolean` | `false`  | `open={true}`           |
| `level` | `number`  | `3`      | `level={2}` for an `h2` |

## Limits

- Item ids must be unique on the page: they name the buttons and regions.
