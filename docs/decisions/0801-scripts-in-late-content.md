# 0801: Scripts inside late content run once, on both paths

**Status:** accepted, 2026-12-31. Item 2 of [0022](0022-loop-wave-four.md). Answers the open question of
[0777](0777-streamed-navigation-tests-and-gaps.md) on scripts written inside an `@await` block.

## What happens

A `script` element written in a block's content travels inside the chunk's `<template>`.

- **Full load.** The parser puts template content in an inert document, where a script is never prepared. When
  the stream script moves `template.content` into the page, the script becomes connected for the first time and
  runs, as a script inserted from a template does.
- **Smooth navigation.** The `late` chunk parses each chunk with `DOMParser` and imports the template into the
  page. A script inside the template's content was not prepared there either, so it runs the same way when
  `placeStreamed` inserts it. Only the scripts of the tail (runtime, client bundles), which `DOMParser` parsed
  outside a template, need `runnable` to run.

Measured in Chromium under `script-src 'self'`: `examples/navigation`'s `/chapters` holds
`script(src="/late.js")` in its late content, which counts its runs on `<html data-late-runs>`. It is `1` after a
full load and `1` after a navigation, also 300 ms later.

## The rule

A script inside an `@await` block runs **once, when its content is placed**, on a full load and after a
navigation alike. It is inserted by script, so it behaves like an `async` script: it does not block parsing, and
two scripts in two blocks run in the order their blocks arrive. Under a strict Content Security Policy it is a file
(`script(src)`), like any other script; an inline script is blocked as anywhere else.

The streaming guide says so; the e2e test keeps both paths equal.

## Rejected

- **Recreating every script of late content with `runnable`**, as the tail's: they already run, and a copy would
  run them twice.
- **Never running them**: content placed late is the page's content; a script the author wrote in it is part of
  it, as it would be if the block's load had been fast.
