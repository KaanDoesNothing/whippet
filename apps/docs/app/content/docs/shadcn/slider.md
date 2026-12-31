---
title: Slider
description: "Slider from the shadcn/ui port: a range input in the theme."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Slider.whip
---

`Slider` picks a number in a range: a native `<input type="range">` in the theme.

::Sample(name="shadcn/Slider")

::ShadcnDemo(label="Slider example")
  ::Example

Add it to your app with `whippet ui add slider`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Its value submits with its form; read it in an action or a server route.

## Keyboard

| Key | Does |
| --- | ---- |
| Arrow keys | Move by `step`. |
| Page Up, Page Down | Move by a larger step. |
| Home, End | Go to `min` or `max`. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `value`, `min`, `max`, `step` | `number` | `0`, `0`, `100`, `1` | `max={10}` |
| `disabled` | `boolean` | `false` | `disabled={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- `range={[20, 80]}` gives two thumbs with a filled part between them, labelled by `labels` and submitted as `names`; `bind:range` keeps them in your state ([decision 0677](/contributing/decisions)).
- The part left of the thumb is not filled with the primary colour; browsers style it differently and only Firefox has a part for it.
