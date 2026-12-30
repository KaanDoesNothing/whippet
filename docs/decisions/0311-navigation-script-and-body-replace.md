# 0311: A separate navigation script, and the body is replaced, not morphed

**Status:** accepted, 2026-12-30. Refines [0011](0011-navigation-spa-effect.md) and **changes one word of it**,
raised with the lead: 0011 says the new `<body>` is "morphed into the current one".

## A separate script

Measured on 2026-12-30 (Bun 1.5.0, minified, gzip):

| Script                                          | Size    |
| ----------------------------------------------- | ------- |
| live runtime (Alpine, morph, client components) | 29.1 kB |
| navigation (`src/client/navigate/entry.ts`)     | 5.3 kB  |

Linking the runtime on every page would add 29 kB to static pages that need 5, and putting navigation inside the
runtime would grow it by about 18 %, past the benchmark's 10 % size check. So navigation is its own bundle,
served at `<path>/navigate/<hash>.js` like the runtime (0191), and `@whippetHead` links it on every page when the
option is on (`PageStyles.navigation`), before the runtime. A page with live components loads both; the two talk
only through DOM events (0312). The benchmark tracks the navigation script's size as its own line.

## Replace, not morph

Morphing needs Alpine's morph plugin, most of the runtime's size, so a light separate script cannot morph.
Replacing is also the better behaviour across pages, and it is what Livewire's `wire:navigate` and Turbo Drive do:

- every live component and island of the new page starts exactly as on a full load, and no old element is reused
  for a different component (a morph matches elements by position and could hand one component's listeners and
  snapshot to another);
- what should survive says so with `data-persist="name"`, the vocabulary 0011 already defines.

Persisted elements are moved with `Element.moveBefore` where the browser has it (Chromium 133+), which keeps
iframes loaded and media playing; elsewhere with `insertBefore` in the same task, which keeps media playing but
reloads iframes. Both bodies are in the document while the elements move, as `moveBefore` requires. Scripts in the
new body are recreated so they run, as on a full load (a strict CSP still blocks inline ones, also as on a full
load).

## Consequences

- The brief's wording and 0011 say "morphed"; the docs say "replaced, keeping `data-persist` elements".
- `<html>`'s `lang`, `dir` and `class` follow the new page (locales, decision 0291).
