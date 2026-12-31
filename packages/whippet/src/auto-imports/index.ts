/**
 * Opt-in auto-imports (decisions 0445 to 0447): components in configured folders and listed helpers usable in
 * templates without `@import`. The compiler stays pure: the loader adds the import lines, `whippet check` and the
 * language server add imports to the shadow, and the ESLint parser treats the names as known globals.
 *
 * Modules (`defineModule`'s `addComponentsDir`) call {@link registerAutoImports} to add their own folders.
 *
 * @example
 * ```ts
 * import { registerAutoImports } from "../auto-imports";
 * registerAutoImports("/repo/node_modules/my-module/components");
 * ```
 */
export { checkAutoImports, type AutoImportsOptions, type ComponentsFolder, type HelperImports } from "./config";
export {
  autoImportTable,
  clearRegisteredAutoImports,
  registerAutoImports,
  registeredAutoImports,
  withRegistered,
  type AutoImport,
  type AutoImportTable,
} from "./registry";
export { freeNamesInShadow, usedFreeNames } from "./free";
export {
  injectAutoImports,
  importStatements,
  restoreDevComments,
  restoreDiagnostic,
  shadowImports,
  specifierFor,
  type Injection,
} from "./inject";
export {
  configAutoImports,
  manifestRoot,
  MANIFEST_PATH,
  projectAutoImports,
  readManifest,
  resetProjectAutoImports,
  tableForFile,
  writeManifest,
  type AutoImportsManifest,
} from "./manifest";
