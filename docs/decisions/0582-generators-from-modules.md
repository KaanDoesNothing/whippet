# 0582: Modules add generators through the `make:generators` hook

**Status:** accepted, 2026-12-30. Extends [0435](0435-module-hooks.md).

A module adds kinds to `whippet make` with a hook, like `prerender:routes` adds paths:

```ts
whippet.hook("make:generators", ({ generators }) => {
  generators.push({
    kind: "report",
    description: "A weekly report",
    files: ({ name }) => [{ path: `app/reports/${name}.ts`, contents: "..." }],
  });
});
```

A `MakeGenerator` (exported as a type from `whippet-lang/modules`) has `kind`, `description`, optional `usage` and
`requires`, `files(input)` returning the files or a message for a bad name, and optional `next(input)` for the hint.
The built-in kinds are `MakeGenerator`s too, so a module may also replace one by removing it from the array.

`whippet make` loads the config (layers and modules) to call the hook. When the config does not load, it says so
and continues with the built-in kinds, because making a file should not depend on the app starting.

Every path a generator returns is checked before anything is written: relative, `/` separated, without `..`, so a
module cannot write outside the project.

Not chosen: an `addGenerator` method on the module host. A hook keeps the host's surface unchanged and lets a module
see and change the whole list.
