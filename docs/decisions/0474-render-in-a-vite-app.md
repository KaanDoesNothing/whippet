# 0474: `render()` for a Vite app

**Status:** accepted, 2026-12-30. Item 7 of [0013](0013-nuxt-parity-scope.md) (Vite support).

## Decision

A Vite app serves pages itself, without the Elysia plugin. `render(component, props, { context? })` from
`whippet-lang/vite` renders a component with a context shaped like the plugin's (prototype-free, with a disabled
session, and the runtime config and storage hidden) and returns `{ html, css, head }`: the CSS of every component and
stylesheet the component reaches, in page order ([0152](0152-styles-in-the-page-head.md)), and that CSS as a `<style>`
element.

Live components, `@route` loads and sessions need the plugin and are not available. The module imports nothing from
Vite at runtime, so a production server can import it.
