# 0818: Account ids are never reused; sessions also check the account's `createdAt`

**Status:** accepted, 2026-12-31. Settles the third open trade-off of [0795](0795-request-surface-audit.md).
Amends [0561](0561-account-stores.md) and [0563](0563-who-the-user-is.md).

## Problem

An account session names its user by id and `authVersion`. A custom store that reuses ids after a delete (SQL
integer keys without `AUTOINCREMENT`) would let a leftover session of a deleted account open the next account with
that id, whose `authVersion` starts at 1 again. The built-in stores use UUIDs or a counter that never goes back.

## Decision

- The `AccountStore` contract and the accounts guide say it: ids are never reused, and `createdAt` keeps the value
  it was created with.
- A small runtime guard as well: a session also stores the account's `createdAt` (`userCreatedAt`), and a session
  whose value differs from the account's ends, like one whose `authVersion` is out of date. A later account under
  a reused id was created later, so its sessions are its own. The cost is one number in the session.
- Sessions written before this change have no `userCreatedAt` and end once; nothing is published, so that only
  signs out development sessions.
- Remember-me and API tokens are not changed: the contract already says deleting a user deletes their tokens.

Test: `packages/whippet/test/accounts/security.test.ts`, "a custom store that reuses ids".
