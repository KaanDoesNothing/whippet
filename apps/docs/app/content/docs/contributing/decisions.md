---
title: Decision records
description: "Why and how Whippet writes down its design decisions, and every record so far."
imports:
  DecisionList: ../../../components/DecisionList.whip
---

Every design choice the brief leaves open, every change to the brief, and every new dependency gets a short record in `docs/decisions`. The records are how the project remembers why something is the way it is.

## Writing one

- Name it `NNNN-short-title.md`, with the next free number. Related records share a range, such as 0170 to 0179 for live components.
- Start with `# NNNN: Title` and a status line: `**Status:** proposed`, `accepted`, `open` or `superseded`, with the date.
- Then the decision, why, the alternatives considered, and the consequences. Keep it short and plain.
- A record that replaces another says so, and the old one gets a note that points to the new one. Records are not deleted.
- A record with status `open` lists problems not solved yet, with what the code does meanwhile.

## Every record

This list is read from the folder when the site is built.

::DecisionList
