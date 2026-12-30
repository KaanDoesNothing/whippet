---
title: Control flow
description: "@if, @for with @empty, @match and @let."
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

## @let

::Sample(name="reference/let")

::Output(name="reference/let")

`@let name = expr` names a value for the lines that follow it. The expression may continue over several lines until its brackets close.

## Compiled result

Control flow becomes plain JavaScript: `@if` an `if`, `@for` a `for...of` loop with a check for `@empty`, `@match` a chain of comparisons and `@let` a `const`. Nothing is interpreted at render time.

::Compiled(name="reference/for")
