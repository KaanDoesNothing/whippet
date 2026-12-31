---
title: Sonner
description: "Toaster from the shadcn/ui port: Sonner-style toasts on Whippet's built-in toasts."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Sonner.whip
---

`Toaster` gives Whippet's built-in [toasts](/guides/toasts-and-confirm) the look of shadcn/ui's Sonner. Show a toast with `toast()` in browser code, or `dispatch("toast", ...)` in an action.

::Sample(name="shadcn/Sonner")

::ShadcnDemo(label="Sonner example")
  ::Example

Add it to your app with `whippet ui add sonner`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- Put `Toaster` once in the layout, and turn on `toasts: true` in `whippet.config.ts` so actions can send them. It writes a hidden marker; its stylesheet restyles the toast region and moves it to `position`.
- Each toast is announced politely and has a close button; Escape closes the focused one.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `position` | `"top-left" \| "top-center" \| "top-right" \| "bottom-left" \| "bottom-center" \| "bottom-right"` | `"bottom-right"` | `position="top-center"` |
| `richColors` | `boolean` | `false` | `richColors={true}` |

## Limits

- Each tone has its icon. A toast takes a `description` and an `action`, `{ label, event }`: its button sends the event on `window`, for `on:undo.window={...}`, and closes the toast ([decision 0678](/contributing/decisions)).
- No promise toasts.
