---
title: Avatar
description: "Avatar from the shadcn/ui port: a round image over a fallback."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Avatar.whip
---

`Avatar` is a round frame for `AvatarImage` over `AvatarFallback`; `AvatarGroup` overlaps several.

::Sample(name="shadcn/Avatar")

::ShadcnDemo(label="Avatar example")
  ::Example

Add it to your app with `whippet ui add avatar`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- The fallback sits under the image, so it shows while the image loads and when there is none. `AvatarImage` needs `alt`: the person's name, or `""` when the name is next to it.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `size` (Avatar) | `"sm" \| "default" \| "lg"` | `"default"` | `size="lg"` |
| `src`, `alt` (AvatarImage) | `string` | required | `src="/ada.png" alt="Ada"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- A broken image hides, so the fallback under it shows, also when it failed before the page's script ran ([decision 0677](/contributing/decisions)).
