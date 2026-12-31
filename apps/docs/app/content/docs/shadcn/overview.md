---
title: shadcn/ui port
description: "Whippet versions of the shadcn/ui components: the same names, props, variants and theme, copied into your app by whippet ui add."
imports:
  Callout: ../../../components/Callout.whip
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Card.whip
---

The shadcn/ui port gives Whippet the components of [shadcn/ui](https://ui.shadcn.com): the same names, props, variants and Tailwind classes, themed by the same CSS variables, so a theme from shadcn/ui's gallery fits as is. Like shadcn/ui, it is code you own: `whippet ui add` copies the components into your app, where you change them as you like.

::Sample(name="shadcn/Card")

::ShadcnDemo(label="Card example")
  ::Example

## How it works

- **Set up once.** `whippet ui init` writes the theme into your Tailwind input, turns on `tailwind` and `colorMode` in `whippet.config.ts`, and writes `whippet-ui.json`. See [theming](/shadcn/theming) and the [CLI](/shadcn/cli).
- **Copy what you use.** `whippet ui add button dialog` writes `app/components/ui/Button.whip`, `Dialog.whip` and the files they need. Or import a component from the package, `@import Button from "whippet-lang/ui/shadcn/Button.whip"`, as these pages do.
- **The same props.** `variant`, `size` and the part names follow shadcn/ui. `class` is merged last with [cn()](/shadcn/cn), so your Tailwind classes win; other attributes go on the element.
- **Native first.** Dialogs, sheets and drawers are the browser's modal `<dialog>`, opened with invoker commands; checkboxes, switches, radios, sliders, progress bars and selects are native inputs. They need no script, submit with their form and keep the platform's keyboard and screen reader support.
- **The UI kit for behaviour.** Tabs, accordion, dropdown menu, popover, tooltip, combobox, command menu and data table are the accessible [UI kit](/ui/overview) components in the theme. A page sends only the browser code of the components it renders, and nothing is added to the runtime.
- **Events, not callbacks.** Components send events, such as `menuselect` and `openchange`, that `on:` on the call receives, and `bind:open` or `bind:value` keep a prop in your state ([decision 0671](/contributing/decisions)).

## Components

| Component | What it is |
| --------- | ---------- |
| [Button](/shadcn/button) | A button or a link that looks like one, with variants and sizes. |
| [Badge](/shadcn/badge) | A small label, with variants. |
| [Card](/shadcn/card) | A surface with a header, content and footer. |
| [Input](/shadcn/input) | A text field. |
| [Textarea](/shadcn/textarea) | A multi-line text field that grows with its content. |
| [Label](/shadcn/label) | A label for a control. |
| [Separator](/shadcn/separator) | A line between content. |
| [Skeleton](/shadcn/skeleton) | A placeholder shape while content loads. |
| [Alert](/shadcn/alert) | A callout for a message. |
| [Avatar](/shadcn/avatar) | A round image with a fallback. |
| [Breadcrumb](/shadcn/breadcrumb) | The path to the current page. |
| [Pagination](/shadcn/pagination) | Links between pages of results. |
| [Table](/shadcn/table) | A styled table. |
| [Dialog](/shadcn/dialog) | A modal dialog on the browser's <dialog>. |
| [Alert Dialog](/shadcn/alert-dialog) | A modal question that needs an answer. |
| [Sheet](/shadcn/sheet) | A dialog along one edge of the screen. |
| [Drawer](/shadcn/drawer) | A panel that slides in from the bottom. |
| [Checkbox](/shadcn/checkbox) | A native checkbox in the theme. |
| [Switch](/shadcn/switch) | An on and off switch on a native checkbox. |
| [Radio Group](/shadcn/radio-group) | Native radio buttons in a group. |
| [Progress](/shadcn/progress) | A progress bar on the native <progress>. |
| [Slider](/shadcn/slider) | A range input in the theme. |
| [Select](/shadcn/select) | A native select in the theme. |
| [Tabs](/shadcn/tabs) | Tabs on the UI kit's accessible Tabs. |
| [Accordion](/shadcn/accordion) | Sections that open and close, on the UI kit's Accordion. |
| [Dropdown Menu](/shadcn/dropdown-menu) | A menu button on the UI kit's DropdownMenu. |
| [Popover](/shadcn/popover) | A panel next to its button, on the UI kit's Popover. |
| [Tooltip](/shadcn/tooltip) | A description on hover and focus, on the UI kit's Tooltip. |
| [Combobox](/shadcn/combobox) | A text field with a filtered list, on the UI kit's Combobox. |
| [Command](/shadcn/command) | A command menu in a dialog, on the UI kit's CommandPalette. |
| [Data Table](/shadcn/data-table) | Sorting, filtering, paging and selection, on the UI kit's DataTable. |
| [Sonner](/shadcn/sonner) | Toasts in the theme, on Whippet's built-in toasts. |
| [Form](/shadcn/form) | Labels, descriptions and messages for defineForm fields. |

## Credit and licence

The port is based on [shadcn/ui](https://ui.shadcn.com) by shadcn, MIT licensed: the names, props, variants, Tailwind class lists, theme variables and structure are adapted from it; no React code is included. The icons are paths from [Lucide](https://lucide.dev) (ISC). `whippet ui add` writes their notices to `app/components/ui/LICENSE.md`.

::Callout(title="An experiment" tone="note")
  Like the rest of Whippet, the port is an experiment built to see what AI can do. Its props may change.

## Limits

- Components are Whippet components, not React: there is no `asChild`. Button and Badge take `href` and `as` instead ([decision 0673](/contributing/decisions)), and the parts that open dialogs are Buttons with invoker commands.
- Menus, ToggleGroup, Command and NavigationMenu are written with nested parts as in shadcn/ui ([compound components](/reference/composition#compound-components-children-and-children-expr), [decision 0691](/contributing/decisions)), and also take their entries as data.
- What differs from shadcn/ui is listed on each component's page and in [decision 0680](/contributing/decisions).
