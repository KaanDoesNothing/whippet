---
title: Sidebar
description: "Sidebar from the shadcn/ui port: a sidebar layout that a trigger or Ctrl+B shows and hides."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Sidebar.whip
---

`SidebarProvider` holds a `Sidebar` and a `SidebarInset`. A `SidebarTrigger`, or Ctrl+B (Cmd+B on Apple platforms), shows and hides the sidebar: on wide screens it slides away, on narrow ones it opens over the page.

::Sample(name="shadcn/Sidebar")

::ShadcnDemo(label="Sidebar example")
  ::Example

Add it to your app with `whippet ui add sidebar`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- `open` on the provider is the wide-screen state and bindable ([decision 0671](/contributing/decisions)).
- A hidden sidebar is out of the tab order and hidden from assistive technology. Its colors are the theme's `--sidebar` variables, which `whippet ui add sidebar` adds to your stylesheet when it lacks them.

## Keyboard

| Key | Does |
| --- | ---- |
| Ctrl+B, Cmd+B | Show or hide the sidebar. |
| Escape | Close it over a narrow page. |

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `open` (provider) | `boolean` | `true` | `bind:open={sidebar}` |
| `side` (sidebar) | `"start" \| "end"` | `"start"` | `side="end"` |
| `collapsible` (sidebar) | `"offcanvas" \| "none"` | `"offcanvas"` | `collapsible="none"` |
| `href`, `active`, `as` (menu button) |  |  | `active={true}` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |

## Limits

- No icon-only collapsed mode, and the state is not kept in a cookie.
