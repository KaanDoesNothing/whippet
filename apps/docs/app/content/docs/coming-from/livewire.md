---
title: Coming from Livewire
description: "Whippet's live components follow Livewire's model closely: server state, actions and a morphing runtime. What maps to what."
imports:
  Sample: ../../../components/Sample.whip
---

Whippet's live components work like Livewire's. The server renders the component. The browser sends an action with the state. The server runs it, renders again and sends back HTML, which the runtime morphs into the page. If you know Livewire, you know the model.

```php
class Counter extends Component
{
    public int $count = 0;

    public function increment(): void
    {
        $this->count++;
    }

    public function render()
    {
        return view('livewire.counter');
    }
}
```

```html
<div>
    <button wire:click="increment" wire:loading.attr="disabled">Add one</button>
    <p>Clicked {{ $count }} times.</p>
</div>
```

The same in Whippet, in one file:

::Sample(name="coming-from/Counter")

The Livewire code is shown for comparison and is not checked. The Whippet is compiled and type-checked when this site is built.

## What maps to what

| Livewire | Whippet |
| --- | --- |
| Public property | `state` in [@server](/reference/server) |
| Computed property, or data fetched in `render()` | `load`, run before every render |
| Action method | `action`, whose parameters each need a `t` schema |
| `wire:click="increment"` | `on:click={increment()}` |
| `wire:model` | `bind:value`, on state with a `t` schema |
| `wire:model.live.debounce.300ms` | `bind:value` plus `on:input.debounce.300ms={search()}` |
| `wire:loading` | `pending(action)` and `pending()` |
| `$this->addError()`, `validate()` | `fail({ field: "message" })`, read as `errors.field` |
| `$this->dispatch()` | `dispatch(event, detail)` |
| `mount()`, authorization | Initial state, and `guard`, which runs before every action too |
| Alpine for browser-only state | [@client](/reference/client), compiled ahead of time |

A search, with a debounce and a pending state:

::Sample(name="coming-from/Search")

## Different

- **The snapshot is signed, and the browser can read it.** Livewire also signs its snapshot. In Whippet only state with a `t` schema can be changed by the browser at all, and every value is checked against its schema on the way in.
- **Types end to end.** Props, state, loads and the template are TypeScript, so `whippet check` finds a misspelled field in the markup.
- **No live component inside another.** Livewire nests components. Whippet refuses it ([WHIP5004](/errors/whip5004)); put them side by side or inside an island.
- **Browser state is part of the language.** `@client` state and handlers compile to plain functions, so a strict Content Security Policy works without `'unsafe-eval'`.

## What Livewire does that Whippet does not

- Livewire is mature, documented, widely used and part of the Laravel ecosystem. Whippet is an experiment.
- File uploads, polling, lazy loading, pagination helpers, URL-bound properties and full-page components have no Whippet equivalent yet.
- Livewire runs anywhere PHP runs. Whippet runs on Bun with Elysia only.
