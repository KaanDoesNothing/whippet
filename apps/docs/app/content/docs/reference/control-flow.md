---
title: Control flow
description: "@if, @for with @empty, @await with @pending and @catch, @match and @let."
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

Control flow runs on the server while the page renders.

## @if, @else if, @else

::Sample(name="reference/if")

::Output(name="reference/if")

Each branch applies to the lines indented below it. `@else` without an `@if` before it is [WHIP2007](/errors/whip2007), and a branch with nothing indented below it is [WHIP2010](/errors/whip2010).

## @for and @empty

::Sample(name="reference/for")

::Output(name="reference/for")

`@for item, index in items key item.id` repeats its content for each item. The index and the key are optional in static components. Keys are required in live components ([WHIP3008](/errors/whip3008)). `@empty` renders when the list has no items. A malformed loop is [WHIP2006](/errors/whip2006).

## @match, @case, @default

::Sample(name="reference/match")

::Output(name="reference/match")

`@match` renders the first `@case` equal to the value, or `@default`. When the value has a union type, [whippet check](/tooling/check) reports a member without a case as [WHIP3002](/errors/whip3002).

## @await, @pending, @catch

::Sample(name="reference/await")

::Output(name="reference/await")

`@await value` renders its content once the value has loaded, with the loaded value under the same name; `@await expression as name` names it. The value is usually a load made with `defer()` in `@route`, and may be any promise or plain value. `@pending` shows while it loads on a [streamed page](/guides/streaming); elsewhere the page waits and `@pending` never shows, as in the output above. `@catch error` shows when it fails; without `@catch`, a short alert message shows and the error is logged. `@await` is [WHIP3032](/errors/whip3032) in a live component and [WHIP3026](/errors/whip3026) in a block that renders in the browser.

## @let

::Sample(name="reference/let")

::Output(name="reference/let")

`@let name = expr` names a value for the lines that follow it. The expression may continue over several lines until its brackets close.

## Compiled result

Control flow becomes plain JavaScript: `@if` an `if`, `@for` a `for...of` loop with a check for `@empty`, `@match` a chain of comparisons and `@let` a `const`. Nothing is interpreted at render time.

::Compiled(name="reference/for")
