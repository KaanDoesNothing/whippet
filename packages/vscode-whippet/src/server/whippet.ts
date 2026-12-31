/**
 * The parts of `whippet-lang` the language server uses. The compiler is public (`whippet-lang/compiler`); the
 * checker's diagnostics mapping, project loading and the reverse mapping are not, so they are imported from the
 * workspace source here, in one place. The server is bundled into `dist/`, so nothing resolves them at run time
 * (decision 0231).
 */
export { analyze } from "../../../whippet/src/compiler/analyze";
export { parse } from "../../../whippet/src/compiler/parser";
export { shadow } from "../../../whippet/src/compiler/shadow";
export type { Diagnostic, Span } from "../../../whippet/src/compiler/diagnostics";
export type * as ast from "../../../whippet/src/compiler/ast";
export type { ShadowMapping } from "../../../whippet/src/compiler/shadow";
export { mapShadowRange } from "../../../whippet/src/compiler/shadow";
export { mapShadowDiagnostic } from "../../../whippet/src/check/diagnostics";
export type { ShadowFile } from "../../../whippet/src/check/host";
export { loadProject, normalize, type Project } from "../../../whippet/src/check/project";
export { mapSourceOffset } from "../../../whippet/src/check/lsp-map";
export { shadowImports } from "../../../whippet/src/auto-imports/inject";
export { tableForFile } from "../../../whippet/src/auto-imports/manifest";
