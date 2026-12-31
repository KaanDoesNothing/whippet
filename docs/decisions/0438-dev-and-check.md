# 0438: Layers in `whippet dev` and `whippet check`; module types

**Status:** accepted, 2026-12-30.

- Resolving a project (not a build's output) writes `.whippet/layers.json`, the layer folders base first.
- `whippet dev` watches the project as before. After every start of the app process it reads that file and also
  watches each layer folder outside the project (`cli/watch-layers.ts`).
- `whippet check` loads the config first (`prepareCheck`; a config that fails is reported and checking goes on).
  `loadProject` then adds the `app/` folder of each listed layer to the templates it checks, and
  `.whippet/modules.d.ts` to the TypeScript files. `addTypes(declarations)` writes that file, one section per module.
