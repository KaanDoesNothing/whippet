# 0203: Dependency audit in CI

**Status:** accepted, 2026-12-30. Part of item 9 of [after-milestone-9](../plans/after-milestone-9.md). Adds no
dependency.

Bun 1.5 has `bun audit`, which checks every installed package against the npm advisory database. It was verified
here: it passes on this lockfile, and in a scratch project with `minimist@1.2.5` it reports the critical
advisory and exits with code 1. `--ignore=<GHSA id>` skips one advisory.

`bun run audit` runs `bun audit --audit-level=moderate`, and CI runs it as its own step after `bun install`.

It is **not part of `bun run check`**: it needs the registry, and `check` must give the same answer offline and
on an unchanged tree. A new advisory failing CI on an unrelated change is intended: someone should look. If an
advisory does not apply (a development-only package, an unreachable code path), add `--ignore=<GHSA id>` to the
script with a comment giving the reason.
