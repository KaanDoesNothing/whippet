# 0882: Blueprint create and update rules see the values

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). Changes the "list and create pass no subject" point of
[0604](0604-blueprint-authorization.md). No syntax change, no new dependency.

## Problem

The tracker exposes issues through a blueprint. An issue belongs to a project, and a project to a team; only members
of that team may file an issue there. `projectId` is writable, since a client must say where the issue goes.

0604 checked `issues.create` with no subject, before the body was read, and `issues.update` with the stored row only.
So the rule could not see which project a new issue names, and a member of any team could file issues into every
other team's projects. A `PATCH` with another `projectId` moved an issue out of the user's team the same way. 0604
pointed such rules at `scope` and `assign`, but `scope` narrows reads only and `assign` receives the context, not the
body, so neither can refuse a write. The only way out was to replace the generated endpoints, which defeats the
blueprint.

## Decision

- **Create** reads and checks the body first, then calls the `create` rule with the row it would insert: the body with
  `assign`'s values on top (what `insert` receives). A guest is still refused with `401` before the body is read.
- **Update** checks `update` with the stored row as before, and then again with the row as it would be after the
  patch (`{ ...row, ...patch }`). Both must pass: the first says the user may change this row, the second that the
  result is a row they may write.
- Rules that ignore their subject, such as `create: () => true`, behave as before.

A user the policy refuses every create now gets `422` for a body the model refuses, before `403`. The body check
reveals only the model's own rules, which the user could read from any successful request, so this leaks nothing.

## Alternatives

- **An `authorizeWrite(ctx, values)` blueprint option.** A second place for rules that belong in the policy.
- **Checking `create` on the patched row of an update.** Moving a row is an update of that row, and the same rule
  reads naturally for both, so `update` is checked twice instead.
