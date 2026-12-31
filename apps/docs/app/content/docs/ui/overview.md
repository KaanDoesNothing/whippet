---
title: UI components
description: "whippet-lang/ui: accessible tabs, accordion, menus, combobox, tooltip, popover, dialogs, data table, command palette and skeletons, written in Whippet."
imports:
  Callout: ../../../components/Callout.whip
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Tabs.whip
---

`whippet-lang/ui` is a set of components written in Whippet itself: tabs, an accordion, a dropdown menu, a combobox, a tooltip, a popover, dialogs and drawers, a data table, a command palette and skeleton placeholders. Each follows its [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/patterns/) pattern for roles, keyboard and focus, works in light and dark, right to left and at 360 px, and runs under a strict Content Security Policy. Import one by path and call it:

::Sample(name="ui/Tabs")

::Demo(label="Tabs example")
  ::Example

## How it works

- **One import per component.** `@import Tabs from "whippet-lang/ui/Tabs.whip"`. A page sends the browser code and the stylesheet of the components it renders and nothing else, and adds nothing to the runtime.
- **Typed props.** `whippet check` reads each component's `@props`, so a missing or wrong prop is an error at the call, as for your own components.
- **Server first.** The server renders every component in its first state, so nothing jumps when the script arrives. Browser code is compiled ahead of time like your own `@client` code: no `eval`, no inline script and no `style` attribute.
- **Your content stays yours.** Content you pass in (tab panels, accordion sections, dialog bodies) keeps its own handlers, bindings and live components.
- **Events, not callbacks.** Components that report a choice send an event that bubbles, such as `menuselect` or `tablechange`. Handle it on an element around the component, for example with an action of a live component: `div(on:menuselect={remove($event.detail)})`.
- **Auto-imports.** With `autoImports: true`, add `ui` from `whippet-lang/ui` to `modules` in `whippet.config.ts` and call the components without `@import` lines.

## Theming

Colors, radius and motion come from custom properties with light and dark defaults. Set them on `:root`, or on any element to change one part of the page:

| Property                                  | Used for                                         |
| ----------------------------------------- | ------------------------------------------------ |
| `--ui-bg`, `--ui-fg`, `--ui-muted`        | Surfaces, text and secondary text                |
| `--ui-surface`, `--ui-hover`, `--ui-selected` | Header cells, hovered and active items      |
| `--ui-border`, `--ui-radius`, `--ui-shadow` | Borders, corners and the shadow of popups      |
| `--ui-accent`, `--ui-focus`               | The selected tab and focus outlines              |
| `--ui-backdrop`                           | Behind dialogs, drawers and the command palette  |
| `--ui-duration`                           | Every transition; `0ms` under reduced motion     |
| `--ui-font`, `--ui-gap`                   | The font and the gap between controls            |

Dark values apply when the system prefers dark, unless the [color mode](/guides/color-mode) chose light, and whenever `<html>` has the `dark` class. Every rule of the kit has zero specificity and sits in the `components` cascade layer (its tokens in `theme`), so your own classes and Tailwind utilities always win. Class names start with `ui-`, such as `ui-button` and `ui-input`, which you can reuse.

::Callout(title="Browser support" tone="note")
  Dialogs, drawers and popovers use the browser's own `<dialog>`, invoker commands and popovers, so they need no script. They work in current Chrome, Edge, Firefox and Safari. Older browsers show the buttons but do not open the dialog.

## Components

- [Tabs](/ui/tabs) and [Accordion](/ui/accordion) for sections of a page.
- [Dropdown menu](/ui/dropdown-menu), [Combobox](/ui/combobox) and [Command palette](/ui/command-palette) for choosing.
- [Tooltip](/ui/tooltip), [Popover](/ui/popover) and [Dialog and drawer](/ui/dialog) for content on top.
- [Data table](/ui/data-table) for sortable, filterable, paged rows.
- [Skeleton](/ui/skeleton) for placeholders while data loads.

The `examples/ui` gallery in the repository shows each one, and its browser tests check the keyboard, axe in both themes and 360 px.

## Limits

- The components are an experiment, like the rest of Whippet. Their props may change.
- Props are server values: a component cannot take a function to run in the browser. Use its events.
