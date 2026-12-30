# 0051: Typed props for TypeScript importers

**Status:** accepted, 2026-12-30

`render(Login, { eror: null })` in a `.ts` route must fail `tsc`. TypeScript knows `.whip` modules only from the
`declare module "*.whip"` wildcard, whose props are an open record.

**Decision:** `whippet types` writes one declaration per `.whip` file to `<root>/.whippet/types/<path>.d.whip.ts`,
where `<root>` is the folder of the `tsconfig.json`. A project opts in with:

```json
{
  "compilerOptions": {
    "allowArbitraryExtensions": true,
    "rootDirs": [".", ".whippet/types"]
  }
}
```

`allowArbitraryExtensions` makes TypeScript look for `Login.d.whip.ts` when it resolves `./Login.whip`, and
`rootDirs` merges `.whippet/types` with the project folder, so the declaration is found next to the template and
relative imports inside it (`../db`) resolve to the real files. A resolved file wins over the wildcard module.

A declaration copies the file's `@import` lines (prop types may name imported types) and declares
`Component<{ readonly name: Type; readonly other?: Type }>`, with the same optional rule as codegen (decision 0012).

`whippet check` also writes the declarations, but only when `rootDirs` already contains `.whippet/types`, so it never
adds files to a project that has not asked for them. `whippet types` always writes them and prints the config above
when it is missing. Unchanged files are not rewritten, so editors and watchers are not woken.

**Consequences:** `.whippet/` is generated and belongs in `.gitignore`. Running `tsc` alone needs `whippet types`
first (for example in a `pretypecheck` script); `whippet check` does not, because it resolves `.whip` imports to
in-memory shadows itself (decision 0053).
