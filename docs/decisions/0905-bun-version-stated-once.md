# 0905: One Bun version, stated everywhere

**Status:** accepted by the lead, 2027-01-01. Closes item 5 of [0875](0875-first-hour-findings.md) (low). No new
dependency.

## Problem

The brief, getting started and the tutorial said Bun 1.4.5 or later, the README said 1.5, and CI pins and tests
only 1.5.0. Neither package stated `engines`.

## Decision

- **1.5.0 or later everywhere**, the version CI pins (`bun-version: 1.5.0`), rather than adding a 1.4.5 job: every
  recent decision was measured and tested on 1.5.0, and a minimum nobody runs is a promise nobody keeps.
- The brief's "Technical choices" row says 1.5.0, with a note that it said 1.4.5. This is a runtime requirement,
  not syntax or behaviour.
- `whippet-lang` and `create-whippet` declare `"engines": { "bun": ">=1.5.0" }`. Bun does not enforce it; it
  documents the minimum where package tools look for it.
- `apps/docs/test/bun-version.test.ts` reads the pinned version from CI and fails when the README, the brief,
  getting started, the tutorial or either `engines` says another one, so a future bump changes them together.
- Left as is: the deploying guide's note that the Vercel output was tried with Bun 1.4 and 1.3 (that describes what
  was tested, not a minimum), and the docs site's sample project, whose pages are example content.
