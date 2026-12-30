# 0008: Build the remaining milestones without review stops

**Status:** accepted, 2026-12-30.

## Context

The brief says to stop for review after each milestone. After milestone 1 the user asked: "Keep working till you
finished all milestones no stopping otherwise".

## Decision

Milestones 2 to 9 are built one after another. Each still has to pass its own acceptance checks and a clean
`bun run check` before the next starts, and each is merged into `main` locally with its plan in `docs/plans/`.
The other rules stay: nothing is published or deployed without asking, no remote is created without asking, and
syntax changes are recorded here instead of made silently. Open design questions are decided and recorded, then
listed in the final report so the user can revisit them.
