---
title: Clipboard and share
description: "copy(text) and share({ title, url }) from whippet-lang/client for handlers, with toast feedback and fallbacks, under a strict CSP."
imports:
  Snippet: ../../../components/Snippet.whip
---

`copy(text)` puts text on the clipboard and `share({ title, url })` opens the system's share sheet. Both are for handlers, both say what happened in a toast, and both fall back when the browser lacks the API.

::Snippet(file="examples/helpers/app/components/Tools.whip")

## How it works

- `copy` uses the Clipboard API, and a hidden text field when the API is missing or refused. It shows "Copied", or "Could not copy" as an error, and resolves to whether it worked.
- `share` opens the share sheet where there is one (most phones). Where there is none (most desktop browsers), it copies the URL, or else the text or the title, and shows "Link copied". It resolves to `"shared"`, `"copied"`, `"cancelled"` or `"failed"`.
- The toasts use the same region as `toast()` (see [Toasts and confirm](/guides/toasts-and-confirm)). The words follow the page's `lang`.

## Options

| Option            | Type              | Default                              | Example                              |
| ----------------- | ----------------- | ------------------------------------ | ------------------------------------ |
| `message` (copy)  | `string`, `false` | "Copied" in the page's language      | `copy(url, { message: false })`      |
| `message` (share) | `string`, `false` | "Link copied" in the page's language | `share(data, { message: "Copied" })` |

## Security

Neither needs inline script or style: the fallback field is placed through the CSSOM. Browsers allow both only in response to a click or a key press, so call them from a handler.

## Limits

- On the server both do nothing: `copy` resolves to `false` and `share` to `"failed"`.
- The Clipboard API needs a secure context (HTTPS or localhost); elsewhere the fallback runs.
