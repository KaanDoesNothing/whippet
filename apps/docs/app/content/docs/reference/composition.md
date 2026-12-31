---
title: Composition
description: "Components, @children, @slot and @render, class and rest props, @component and @doctype."
imports:
  Compiled: ../../../components/Compiled.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

## Components, @children, @slot and @render

A component is a .whip file, imported with `@import` and called by its capitalized name with attributes as props. This is `Card.whip`:

::Sample(name="reference/Card")

And this calls it:

::Sample(name="reference/slots")

::Output(name="reference/slots")

Lines indented below a component call are its default content, which the component outputs with `@children`. `@slot name` provides named content, which the component outputs with `@render name`.

## class and rest props

::Sample(name="reference/Field")

::Sample(name="reference/attributes")

::Output(name="reference/attributes")

- A prop named `class` is passed as `class="..."` and read as `className` inside the component, because `class` is a reserved word in JavaScript. A prop named `for` is read as `htmlFor` the same way ([decision 0651](/contributing/decisions)).
- `...attrs` in `@props` collects every attribute of the call that is not a declared prop, typed `Readonly<Record<string, unknown>>`. Spread it on an element with `{...attrs}`. Without a rest prop, an attribute the component does not declare is [WHIP5002](/errors/whip5002) ([decision 0652](/contributing/decisions)).
- A rest prop is a name alone; a component has at most one ([WHIP2008](/errors/whip2008)).

## Events and bindings on calls

::Sample(name="reference/Rating")

::Sample(name="reference/call-events")

- `on:name: Type` in `@props` declares an event the component sends, with the type of `$event.detail`. In a handler, `dispatch("name", detail)` sends it from the component's root; it bubbles.
- `on:name={...}` on a call passes the handler to the component in its rest prop, so the component's `{...attrs}` puts it on an element. Events the component sends, and DOM events from inside it such as `click`, reach it. `$event` is a `CustomEvent` of the declared type, or the DOM's event.
- `bind:prop={x}` on a call passes `prop={x}` and updates `x` from the component's `propchange` event. With `value` or `checked` it also binds the native field the rest prop lands on, so `Input(bind:value={email})` works.
- In a client component, a prop with a matching `on:propchange` event is bindable: browser code may change it, and a caller's `bind:` keeps both sides in step.
- Content passed to a component keeps running in its author's code, even inside a client component ([decision 0672](/contributing/decisions)). See [decision 0671](/contributing/decisions) for the details.

## Compound components: children: and @children expr

A component can list the components its content is made of and render those calls itself, as shadcn/ui's `DropdownMenu` renders its `DropdownMenuItem`s. This is `Steps.whip`, whose parts are `Step` calls:

::Sample(name="reference/Steps")

`Step.whip` only declares the props of a step:

::Sample(name="reference/Step")

And this calls it:

::Sample(name="reference/steps-call")

::Output(name="reference/steps-call")

- `children: A | B` in `@props` lists the parts: component names joined by `|`, each imported from its .whip file ([WHIP3033](/errors/whip3033)). In the component, `children` is then the list of those calls in its content, in order. Calls inside `@if`, `@for` and `@match` count; calls inside an element or another component's content do not.
- Each part has `name` (as listed, to tell parts apart), `props` (its declared props, defaults applied), `attrs` (every other attribute of the call, `on:` handlers and `bind:` included), `content`, `slots`, and `children`: its own parts, when its component has a `children:` line too.
- `@children expr` renders content held in a value: `@children part.content`, `@children part.slots.icon`. Plain `@children` renders the content that is not a part, so text and elements can sit next to the parts.
- Spread `part.attrs` on the element that stands for the part, so handlers written on the call run there. A part sends its own events from that element, for example `element.dispatchEvent(new CustomEvent("select", { detail, bubbles: true }))`.
- `whippet check` types `part.props` from the part's `@props` and reports a call in the content that is not a part ([WHIP5007](/errors/whip5007)), unless the component writes plain `@children`.
- A live component cannot have parts; a part's component renders its own body when called outside its parent. See [decision 0690](/contributing/decisions).

## @component

::Sample(name="reference/local-component")

::Output(name="reference/local-component")

`@component Name(props)` declares a small stateless component used only in its file.

## @doctype

::Sample(name="reference/doctype")

::Output(name="reference/doctype")

`@doctype` writes the HTML doctype. Layouts usually start with it and output the page with `@children`.

## Compiled result

A component call renders the imported component with its props, its default content and its slots as functions, so content is only rendered when the component outputs it:

::Compiled(name="reference/slots")
