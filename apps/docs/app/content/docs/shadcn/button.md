---
title: Button
description: "Button from the shadcn/ui port: six variants, eight sizes, and links that look like buttons."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Button.whip
---

`Button` is shadcn/ui's button: a `<button>`, or a link with `href`, in one of six variants and eight sizes. Its classes come from `buttonVariants()`, which any other element can use too.

::Sample(name="shadcn/Button")

::ShadcnDemo(label="Button example")
  ::Example

Add it to your app with `whippet ui add button`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `variant` is `default`, `destructive`, `outline`, `secondary`, `ghost` or `link`; `size` is `default`, `xs`, `sm`, `lg`, `icon`, `icon-xs`, `icon-sm` or `icon-lg`, as in shadcn/ui.
- With `href` it renders an `<a>`, which is what shadcn/ui's `asChild` is used for most. `disabled` on a link sets `aria-disabled` and takes it out of the tab order.
- Attributes it does not declare, such as `name`, `value`, `aria-label` or `commandfor`, go on the element, through its `...attrs` rest prop.
- A click bubbles, so a handler goes on an element around the button: `div(on:click={save()})`. For a button with its own handler, write the element with `buttonVariants()`: `button(class={buttonVariants({ variant: "outline" })} on:click={count++})`.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `variant` | see above | `"default"` | `variant="outline"` |
| `size` | see above | `"default"` | `size="icon"` |
| `type` | `"button" \| "submit" \| "reset"` | `"button"` | `type="submit"` |
| `href` | `string \| null` | `null` | `href="/docs"` |
| `disabled` | `boolean` | `false` | `disabled={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
