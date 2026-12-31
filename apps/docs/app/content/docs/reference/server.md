---
title: "@server: live components"
description: "guard, state, load and action; fail, dispatch, redirect and errors; what the compiler generates and what it refuses."
imports:
  Callout: ../../../components/Callout.whip
  Compiled: ../../../components/Compiled.whip
  Sample: ../../../components/Sample.whip
---

::Sample(name="reference/server")

A component with an `@server` section is **live**. It renders on the server like any other component. Then the browser can call its actions, and the server answers with new HTML. The state lives in a signed snapshot in the page, not in server memory.

## Syntax

`@server` comes after `@props` and before `@client`. It holds six kinds of lines, in any order:

| Line                           | Runs                                            | Notes                                                                                                                                                                              |
| ------------------------------ | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `guard expr`                   | Before the first render and before every action | Throw to stop: `redirect()` sends the visitor away, and `Forbidden` (from `requireRole` in `whippet-lang/auth`) answers 403.                                                       |
| `listen topics`                | After the guard of every render                 | A topic, a model such as `db.posts`, or a list of them, from props and `ctx` only. `publish(topic)`, or any committed write to a listed model, makes the component load and render again on every open page. See [Real-time updates](/guides/real-time) and [Live queries](/guides/live-queries). |
| `refresh every 30s`            | In the browser, on that interval                | Loads and renders again while the tab is visible: `30`, `30s`, `5m` or `1h`, from one second to one day; one line per component. See [Polling](/guides/polling).          |
| `state name = init`            | `init` runs once, on the first render           | Kept in the snapshot between actions. Must be JSON data.                                                                                                                           |
| `state name: t.Schema = init`  | The same                                        | The schema makes it bindable with `bind:`, and the server checks every value the browser sends.                                                                                    |
| `state name: Type = init`      | The same                                        | A plain TypeScript type. Only the server can change it.                                                                                                                            |
| `load name = expr`             | Before every render, after the action           | Never sent to the browser. Sees state and the loads above it.                                                                                                                      |
| `action name(param: t.Schema)` | When the browser calls it                       | Its body is indented below. Every parameter needs a `t` schema.                                                                                                                    |

Expressions may use `await`. A line may continue over several lines while a bracket is open.

## Names available in @server

| Name                      | What it is                                                                                                   |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `ctx`                     | The request's context, from the plugin's `context` option, with `ctx.session`                                |
| `t`                       | Elysia's schema builder, for `state` and action parameters                                                   |
| `fail(errors)`            | Stops the action and records messages by key. The template reads them as `errors.key` until the next action. |
| `dispatch(event, detail)` | Fires a DOM event on the component in the browser after the update                                           |
| `redirect(url)`           | In a guard or an action: the browser navigates to `url`                                                      |

The template also sees `errors`, and `pending(action)`, which is true in the browser while that action runs. `pending()` covers any action of the component. See [events and bindings](/reference/events-and-bindings#pending).

## Guards

::Sample(name="reference/guard")

The guard runs before every action as well as before the first render. A snapshot can be replayed until it expires, so the guard and the action must check permissions against current data. See [the security model](/concepts/security).

## Compiled result

This is what the compiler generated for the first sample when this page was built. The template becomes a `LiveDefinition`: the initial state, the schemas, the guard, the loads, one entry per action, and a `render` that reads state and loads. Event handlers that call actions become JSON in `data-w-on`, which the browser runtime reads.

::Compiled(name="reference/server")

Notice what the browser can reach. The `actions` object has no prototype, so `constructor` or `__proto__` never name an action. Only `draft` is in `bindings`, because only it has a schema.

## Edge cases

- `page` above has no schema, so it is signed but not bindable. The browser can read it in the snapshot; it cannot change it. Snapshots are signed, **not encrypted**. Never keep secrets in state.
- An action's arguments are evaluated in the browser. `goTo(page + 1)` sends a number, and the server checks it against `t.Integer({ minimum: 1 })`.
- State changes only inside actions. Assigning it in a load or the template is [WHIP3009](/errors/whip3009).
- A live component's `@for` needs a `key`, so the browser can match rows across updates: [WHIP3008](/errors/whip3008).
- A page with `@route` cannot be live itself ([WHIP3014](/errors/whip3014)). Put the live part in a component and render it from the page.
- A live component cannot render another live component ([WHIP5004](/errors/whip5004)). Put them side by side, or inside an [island](/reference/client#islands).

## Errors

| Code                         | When                                                     |
| ---------------------------- | -------------------------------------------------------- |
| [WHIP2008](/errors/whip2008) | A malformed `state`, `load`, `action` or `guard` line    |
| [WHIP3008](/errors/whip3008) | `@for` without `key` in a live component                 |
| [WHIP3009](/errors/whip3009) | Server state assigned outside an action                  |
| [WHIP3011](/errors/whip3011) | `bind:` on state without a `t` schema                    |
| [WHIP3012](/errors/whip3012) | A handler calls an action the component does not declare |
| [WHIP3014](/errors/whip3014) | `@server` in a page that has `@route`                    |
| [WHIP5004](/errors/whip5004) | A live component inside a live component                 |

::Callout(title="Read next" tone="tip")
[One click, browser to server and back](/concepts/one-click) follows an action through every check. [The snapshot](/concepts/snapshot) shows what the browser holds.
