---
title: Skeleton
description: "Skeleton from whippet-lang/ui: placeholder lines and shapes while data loads, with one status for screen readers."
imports:
  Demo: ../../../components/Demo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/ui/Skeleton.whip
---

`Skeleton` draws grey lines or a shape where content will appear, so the page keeps its layout while data loads. Show it with the same `show` you would use for a loading text.

::Sample(name="ui/Skeleton")

::Demo(label="Skeleton example")
  ::Example

## How it works

- The shapes are hidden from assistive technology. One status text, `label`, says what is loading, so a screen reader hears it once.
- It has no browser code of its own. Put it inside an element whose `show` reads the loading state: a [fetch](/guides/fetching-data)'s `pending` (`div(show={posts.pending})`) or an action's `pending(save)`.
- The shimmer stops under reduced motion.

## Options

| Prop    | Type                             | Default     | Example                       |
| ------- | -------------------------------- | ----------- | ----------------------------- |
| `lines` | `number`                         | `3`         | `lines={5}` (text shape only) |
| `shape` | `"text" \| "circle" \| "rect"`   | `"text"`    | `shape="circle"`              |
| `label` | `string`                         | `"Loading"` | `label="Loading posts"`       |

## Limits

- Sizes come from the shape. To size it, put a class of your own on an element around it.
