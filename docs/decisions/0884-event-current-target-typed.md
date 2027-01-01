# 0884: `$event.currentTarget` has the type of its element

**Status:** accepted, 2027-01-01. Found by the tracker dogfood app ([0025](0025-dogfooding.md) item 1, findings in
[0870](0870-dogfooding-findings.md)). Extends the `$event` typing of [0262](0262-client-shadow-typing.md). Type
checking only: no syntax change, no runtime change, no new dependency.

## Problem

The tracker's member list changes a role from a `select`:

```whip
select(on:change={change(member.userId, $event.currentTarget.value)})
```

`whippet check` refused it twice: `'$event.currentTarget' is possibly 'null'` and `Property 'value' does not exist on
type 'EventTarget'`. `$event` had the DOM's type for the event's name (`Event` for `change`), whose `currentTarget` is
`EventTarget | null`. The reference says `currentTarget` is the element the handler is written on, and the runtime
makes it so, but the types did not, and templates cannot write a cast without a comment (and should not need one).

## Decision

For a handler on an element with a fixed tag, the shadow module types `$event` as the DOM event intersected with
`{ readonly currentTarget: E }`, where `E` is the tag's entry in `HTMLElementTagNameMap`, else
`SVGElementTagNameMap`, else `HTMLElement` (custom elements). `$$on` takes the tag as a third, optional argument so
TypeScript infers `E` from it.

Handlers with `.window`, handlers on component calls, and elements whose tag is an expression (`{tag}(...)`) keep the
event's own type: their `currentTarget` is the window, the component's root or not known when checking.

Messages that name the event type now name the intersection, such as `InputEvent & { readonly currentTarget:
HTMLInputElement; }`, which also tells the author which element the handler is on.
