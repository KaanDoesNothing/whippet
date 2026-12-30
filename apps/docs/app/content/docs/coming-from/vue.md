---
title: Coming from Vue
description: "Vue renders in the browser; Whippet renders on the server and keeps a little state in the browser. How the ideas map."
imports:
  Output: ../../../components/Output.whip
  Sample: ../../../components/Sample.whip
---

Vue and Whippet share ideas: single-file components, scoped styles, slots, `v-model`-style bindings and event modifiers. They differ in where the work happens. A Vue app runs in the browser and asks the server for data. A Whippet page renders on the server, and sends HTML.

```vue
<script setup lang="ts">
import { ref } from "vue";
defineProps<{ title?: string }>();
const open = ref(false);
</script>

<template>
  <button type="button" :aria-expanded="open" @click="open = !open">{{ title ?? "Details" }}</button>
  <div v-show="open" class="panel"><slot /></div>
</template>

<style scoped>
.panel { padding: 1rem; border: 1px solid #d0d7de; }
</style>
```

The same in Whippet:

::Sample(name="coming-from/Toggle")

The server renders it closed, with `hidden` already set, so nothing flashes before the script loads:

::Output(name="coming-from/Toggle")

The Vue code is shown for comparison and is not checked. The Whippet is compiled, type-checked and rendered when this site is built.

## What maps to what

| Vue | Whippet |
| --- | --- |
| `ref()` in a component | `state` in [@client](/reference/client), for browser-only state |
| Data fetched in `onMounted`, or a store | `load` in [@server](/reference/server), or `load` in a page's [@route](/reference/route) |
| `v-if`, `v-for` | `@if`, `@for` with `key`. They run on the server. |
| `v-show` | `show={...}`, which can change in the browser |
| `:attr="expr"` | `attr={expr}` |
| `@click.prevent="..."` | `on:click.prevent={...}` |
| `v-model` | `bind:value` and `bind:checked` |
| `<slot>`, `<slot name="x">` | `@children`, `@render x` with `@slot x` at the call |
| `<style scoped>` | `@style`, scoped by default |
| Pinia store | [Shared stores](/guides/shared-stores) with `store()` |
| `<dialog>` with focus code | `dialog(modal show={...})`, focus handled |

## Different

- **`@if` and `@for` run on the server only.** They cannot read `@client` state ([WHIP3015](/errors/whip3015)). Use `show` for what changes in the browser, or make the component live and change it in an action.
- **No client-side rendering.** There is no virtual DOM. Browser code updates attributes, text and visibility of HTML the server wrote.
- **Most pages ship no JavaScript.** A page without `@client` state or live components loads no script at all.
- **Data stays on the server.** A load never reaches the browser; only the HTML it produced does.

## What Vue does that Whippet does not

- Vue is mature, with a large ecosystem, devtools and many component libraries. Whippet is an experiment.
- Rich client apps: offline use, client-side routing, editors, drag and drop and animations driven by state. Whippet renders on the server and is not built for them.
- Vue runs anywhere, with any backend. Whippet runs on Bun with Elysia.
