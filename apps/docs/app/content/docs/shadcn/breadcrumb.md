---
title: Breadcrumb
description: "Breadcrumb from the shadcn/ui port: the path to the current page."
imports:
  ShadcnDemo: ../../../components/ShadcnDemo.whip
  Sample: ../../../components/Sample.whip
  Example: ../../../../src/samples/shadcn/Breadcrumb.whip
---

`Breadcrumb` shows where the page sits: links to the pages above it and the current page.

::Sample(name="shadcn/Breadcrumb")

::ShadcnDemo(label="Breadcrumb example")
  ::Example

Add it to your app with `whippet ui add breadcrumb`, or import it from `whippet-lang/ui/shadcn/` as above.

## How it works

- It is a `nav` landmark named "Breadcrumb" around an ordered list; `BreadcrumbPage` has `aria-current="page"`, and separators are hidden from assistive technology.

## Options

| Prop | Type | Default | Example |
| ---- | ---- | ------- | ------- |
| `label` (Breadcrumb) | `string` | `"Breadcrumb"` | `label="You are here"` |
| `href` (BreadcrumbLink) | `string` | required | `href="/"` |
| `class` | `string` | `""` | `class="w-full"` |
| other attributes | any | none | `aria-label="Save"` |
