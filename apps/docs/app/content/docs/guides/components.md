---
title: Components and slots
description: "Split a page into components: props with types and defaults, default content, named slots and local components."
imports:
  Callout: ../../../components/Callout.whip
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

A component is one `.whip` file. Its name is the file name, and it starts with a capital letter when you use it. This is `Panel.whip`:

::Sample(name="guides/Panel")

Use it like an element, with props as attributes. Lines indented below the call are its content:

::Sample(name="guides/panel-use")

It renders:

::Output(name="guides/panel-use")

## How it works

### Default content and slots

- `@children` writes the lines indented below the call.
- `@slot name` inside the call gives named content, and `@render name` writes it in the component. A slot the component does not render is [WHIP3003](/errors/whip3003).
- Content is rendered by the caller's file, so it sees the caller's variables, and its styles are the caller's.
- A slot that was not given renders nothing.

### Local components

A small piece that only one file needs can stay in that file:

::Sample(name="guides/local-badge")

::Output(name="guides/local-badge")

`@component Name(params)` declares a stateless component. Its parameters are written like a TypeScript parameter list.

### Live and static components together

A static component can render live components, and a live component can render static ones. Put live components side by side, or inside an island: see [client state](/guides/client-state#islands-around-live-components).

## Options

### Props

Each line of `@props` is `name: Type`, with an optional `= default`. The type is TypeScript, so a caller that passes `tone="loud"` gets an error from [whippet check](/tooling/check), at the attribute. A prop without a default is required; leaving it out is [WHIP5003](/errors/whip5003), and a prop the component does not declare is [WHIP5002](/errors/whip5002).

Pass values with braces: `Panel(title={user.name})`. Pass a variable of the same name with the shorthand `Panel({title})`.

A component that declares `class: string = ""` takes `class="..."` from its callers and reads it as `className`. A last line `...attrs` collects every other attribute of the call, for `{...attrs}` on an element: see [class and rest props](/reference/composition#class-and-rest-props).

### Events and bindings

A line `on:valuechange: string` in `@props` declares an event the component sends with `dispatch("valuechange", value)`. Callers write `Rating(on:valuechange={last = $event.detail})` or `Rating(bind:value={stars})`, and handlers such as `Button(on:click={save()})` work on any component with a rest prop: see [events and bindings on calls](/reference/composition#events-and-bindings-on-calls).

## Limits

- A live component cannot render another live component ([WHIP5004](/errors/whip5004)), because the outer one re-renders on every action and would lose the inner one's state.
- Local components declared with `@component` are stateless.

::Callout(title="Reference" tone="tip")
  The exact rules are in [composition](/reference/composition), with the code the compiler generates for a call.
