---
title: Emoji
description: "The typed emoji object from whippet-lang/emoji and :shortcodes: in Markdown, written so screen readers read a name."
imports:
  Snippet: ../../../components/Snippet.whip
---

`emoji` from `whippet-lang/emoji` is an object with one entry per emoji: `{emoji.partyPopper}` in a template writes 🎉, wrapped so that screen readers say "party popper" instead of a code point. The editor completes the names, and a misspelled one is an error with the closest name. In Markdown, `:tada:` does the same once `markdown.emoji` is on.

::Snippet(file="examples/helpers/app/components/Tools.whip")

## How it works

Names come from GitHub's emoji list (gemoji 4.1.0), in two forms: each GitHub shortcode in camelCase (`joy`, `thumbsup`, `smileyCat`) and each Unicode description (`faceWithTearsOfJoy`, `thumbsUp`, `flagUnitedStates`). Shortcodes that start with a digit, such as `+1` and `100`, have only the description form (`thumbsUp`, `hundredPoints`).

- **In template text** an emoji writes `<span role="img" aria-label="face with tears of joy">😂</span>`. The label is the Unicode description.
- **Everywhere else** it is the bare character: in an attribute (`title={emoji.joy}`), in a string, as JSON, and in text the browser computes.
- **In Markdown** with `markdown.emoji: true`, `:tada:` and `:partyPopper:` become the same span. Code spans and code blocks keep `:tada:` as written.

The table is part of the server and is never sent to the browser.

::Snippet(file="examples/helpers/app/pages/emoji.md")

## Options

| Option           | Type      | Default | Example                     |
| ---------------- | --------- | ------- | --------------------------- |
| `markdown.emoji` | `boolean` | `false` | `markdown: { emoji: true }` |

Each emoji value has `char`, `label` (the description), `shortcode` (its first GitHub shortcode) and `html` (the span).

## Errors

- [WHIP3030](/errors/whip3030): a template reads `emoji.name` and there is no emoji of that name. The message suggests the closest one.
- [WHIP6009](/errors/whip6009): a Markdown shortcode names no emoji. It stays as written, and the warning suggests the closest name.

## Limits

- Text the browser computes (text that uses client state) shows the bare character without the span.
- `@markdown` blocks in templates do not turn shortcodes into emoji yet.
- Skin tones and other variants are the ones in the list; there is no `tone` option.
