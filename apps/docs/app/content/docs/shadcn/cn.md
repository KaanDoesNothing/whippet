---
title: cn and variants
description: "cn() merges Tailwind classes so the last one wins; variants() builds a component's classes from its props, in the shape of class-variance-authority."
imports:
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

`cn()` joins class values and drops a Tailwind class when a later one sets the same thing, so a caller's `class` overrides a component's defaults. `variants()` builds a component's classes from its props in the shape of `cva` from class-variance-authority, which shadcn/ui uses. Both come from `whippet-lang/ui`.

::Sample(name="shadcn/Cn")

It renders:

::Output(name="shadcn/Cn")

## How it works

- **Joining** works like `clsx`: strings, numbers, arrays, and objects whose truthy keys are classes; falsy values are skipped.
- **Merging** works like `tailwind-merge` for the utilities the port and most apps use: spacing (`p-4` replaces an earlier `px-2`, not the other way round), sizes, colors (`bg-*`, `text-*`, `border-*`, `ring-*`), font size and weight, radius per corner, borders per side, display, position, flex and grid, shadows, opacity, transitions and more. Each set of variants (`hover:`, `dark:`, `md:`, `data-[state=open]:`, `[&_svg]:`) is separate, in any order, and `!important` classes are separate too.
- **Unknown classes are kept.** A class `cn()` does not know, such as a plugin's, always stays, so the worst case is one class too many.
- **`variants(base, { variants, defaultVariants, compoundVariants })`** returns a function of the props. `true` and `false` keys accept booleans, and `class` (or `className`) is merged last.
- **Answers are remembered.** The same class list always merges the same way, so `cn()` keeps the last 1,024 lists it merged, and each `variants()` function keeps the last 256 selections whose `class` is text. A button or badge in a list of 50 rows is merged once, not 50 times. The classes of a component usually come from the template, so the lists seen are few; lists built from data, such as a colour per row, push the oldest out instead of growing without end.
- In a component, `class` is a prop like any other; the component reads it as `className`, because `class` is a reserved word ([composition](/reference/composition)).

## Options

| Function | Takes | Returns |
| -------- | ----- | ------- |
| `cn(...values)` | `ClassValue`: string, number, array, object of booleans, falsy | `string` |
| `variants(base, config)` | base classes; `variants`, `defaultVariants`, `compoundVariants` | `(props?) => string` |
| `VariantProps<typeof f>` | a `variants()` function | the type of its props, without `class` |

## Limits

- `cn()` runs on the server, where templates compute class values from props. A class that changes in the browser uses a class toggle, `.name={state}`.
- It is not the whole of `tailwind-merge`: arbitrary properties (`[mask-type:luminance]`) and plugin utilities are kept as they are, and conflicts between a shorthand and an arbitrary value of another group are not resolved.
- `variants()` reads its config once per selection it remembers: change the classes by making a new `variants()` function, not by changing the config object afterwards.
- No new dependency: both are about 250 lines in the package ([decision 0654](/contributing/decisions)).
