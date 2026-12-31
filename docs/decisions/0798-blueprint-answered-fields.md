# 0798: Blueprints answer every column unless `fields` is listed (kept, documented)

**Status:** superseded by [0815](0815-blueprint-fields-required.md), 2026-12-31: `fields` is now required. Finding 3
of [0795](0795-request-surface-audit.md). Raised for review; refined the docs of [0602](0602-blueprint-queries.md).

## Problem

The blueprint guide said "Nothing is exposed until you list it: the actions, the filters, the sortable and answered
fields, and the fields a client may write." The code does what 0602 decided instead: without `fields`, every column
of the model is answered. A blueprint on a model with a password hash, a token or an internal note sends it to every
user the policy lets `show` or `list`. Severity: **medium** as a documentation fault that could lead an app to leak
columns; the code works as designed.

## Decision

The behaviour is kept, because changing a default that existing apps rely on, without review, is a syntax-level
change in spirit (CLAUDE.md: raise it, do not change it quietly). The docs now say it plainly:

- the guide's opening sentence names answered fields as the exception;
- the guide's Security list and `concepts/security.md` tell apps to list `fields` for any model with a column its
  users may not read.

## For review

Making `fields` required whenever `show` or `list` is enabled, as `writable` is required for `create` and
`update`, would make the guide's original sentence true. It costs one line per blueprint and breaks configs that
omit it, with a startup message naming the fix. Recommended for the next breaking-change window.
