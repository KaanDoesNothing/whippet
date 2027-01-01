---
title: "Tutorial: a live todo list"
description: "Ten minutes from an empty folder to a todo list that updates without reloading, with every step's code checked."
imports:
  Callout: ../../components/Callout.whip
  Sample: ../../components/Sample.whip
  Snippet: ../../components/Snippet.whip
---

In ten minutes you build a todo list. You add tasks, tick them off and remove them, and the page never reloads. You write one page, one data module and one live component.

::Callout(title="Every step is checked" tone="note")
  The code on this page is compiled and type-checked each time the site is built. A test then creates a new project with `create-whippet`, copies the final files into it, and adds, ticks and removes tasks in a real browser. If a step stops working, the docs build fails.

You need [Bun](https://bun.sh) 1.5.0 or later, and git. Whippet is an experiment and is not on npm yet, so you run the starter from a checkout of the repository.

## 1. Create the project

In an empty folder, run:

::Snippet(file="tutorial/create.sh")

Open `http://localhost:3000`. You see the starter's page. Leave `bun run dev` running: every time you save a file, it rebuilds the app and reloads the browser.

The page is `app/pages/index.whip`:

::Snippet(file="create-whippet/templates/minimal/app/pages/index.whip")

`@route` loads data for the page. `h1 {title}` is an `h1` element with the value of `title` in it. Indentation is two spaces and shows what is inside what.

## 2. Show a list

Replace `app/pages/index.whip` with this:

::Sample(name="tutorial/steps/pages/index")

Save, and the browser shows two tasks. `@for` repeats the `li` for each task. `key todo.id` tells Whippet which row is which; live components need it in the next step.

## 3. Keep the tasks in a module

The list should live outside the page, where code can change it. Create `app/todos.ts`:

::Snippet(file="tutorial/app/todos.ts")

This keeps the tasks in memory, so they are gone when the server restarts. A real app would use a database here: `bun:sqlite` is built into Bun.

## 4. Make it live

A component with an `@server` section is **live**: the browser can call its actions. Create `app/components/Todos.whip`:

::Sample(name="tutorial/steps/components/Todos")

Then use it on the page. Replace `app/pages/index.whip` with:

::Sample(name="tutorial/app/pages/index")

Type a task and press Enter. It appears, and the page does not reload. Here is what happened:

- `state draft` is the text in the input. Its `t.String` schema lets the browser send it, and the server checks it: at most 200 characters.
- `bind:value={draft}` connects the input to `draft`.
- `on:submit.prevent={add()}` calls the action when the form is submitted, and stops the browser's own submit.
- `action add()` runs on the server. `fail()` stops it with a message, which the template shows as `errors.draft`. Try adding an empty task.
- `load todos` runs again after every action, so the list is always current.
- `pending(add)` is true while the request is on its way, so the button cannot be pressed twice.

## 5. Tick off and remove

Replace `app/components/Todos.whip` with the final version:

::Sample(name="tutorial/app/components/Todos")

Two new actions take the task's id. `t.Integer()` checks it on the server, so a forged request cannot send anything else. `.done={todo.done}` adds the class `done` when the task is done, and `@style` holds CSS that applies to this component only. The last line counts what is left, and `aria-live` lets screen readers announce it.

## 6. Check and build

Stop the dev server with Ctrl+C, then:

::Snippet(file="tutorial/finish.sh")

`bun run check` finds type errors in templates as well as TypeScript, such as a misspelled task field. Your project now looks like this:

::Snippet(file="tutorial/tree.txt")

## What you built

A page rendered on the server, and a live component whose state travels in a signed snapshot. Each click sends one small request; the server checks it, runs the action, renders the component again and sends back its HTML. No API to write, and no client-side state to keep in step.

## Next

- Follow [one click](/concepts/one-click) from the browser to the server and back.
- Give each visitor their own list with [sessions](/guides/sessions).
- Add browser-only state, such as a filter, with [client state](/guides/client-state).
- Read the [@server reference](/reference/server).
