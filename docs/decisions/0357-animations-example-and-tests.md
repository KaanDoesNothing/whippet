# 0357: The animations example and its tests

**Status:** accepted, 2026-12-30. Part of [0012](0012-animations.md).

`examples/animations` is a small file-routed site with `navigation: true` and a strict Content Security Policy
(`default-src 'self'; script-src 'self'; style-src 'self'`, no `unsafe-*`). Its home page has an island (`show`
with `fade`, a class-based toast, a custom `use` transition, `in:fly` with options from client state and `out:fade`,
a modal dialog with `scale`) and a live list (`slide` and `animate:flip` on keyed items, a server `@if` note with
`fade`, a modal dialog in a server `@if`). Its stylesheet holds the toast's classes as Tailwind would write them.

`test/animations.e2e.ts` (Chromium, in `bun run e2e`) records every `element.animate` call and every
`document.startViewTransition` with an init script, and checks: nothing animates on load; `show` fades in, stays
while fading out, then hides; seven and five rapid clicks run one reversed animation and end in the right state;
`in:`/`out:` differ and read client state; the custom keyframes play; the toast's enter and leave classes follow
its CSS transition; added items slide in, removed ones stay inert, `aria-hidden` and `data-w-leaving` until they
slid out; reversing the list moves exactly the items that moved; a burst of adds, removals and a reverse leaves no
stray or duplicate item; the server's note fades both ways; the dialog scales in with its backdrop, out on Escape
and on Close, and focus returns; the server's dialog scales out on top before it is removed; reduced motion makes
everything instant (no `animate` call, no view transition); a page swap runs in a view transition with the `hero`
name on both pages, removed afterwards; axe finds nothing; and no test triggers a CSP violation.

The pure parts (attribute parsing, keyframes, CSS time lists, the class-based ending on a fake clock, flip
durations, `defineTransition`) are unit tested in `packages/whippet/test/client/animate.test.ts`; the compiler's in
`test/client-compiler/transitions.test.ts`, `whippet check`'s in `test/check/client.test.ts`, and the tools' in their
packages. No new dependencies.
