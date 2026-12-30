/**
 * Type diagnostics of a `.whip` file from its project's `LanguageService`, mapped and worded exactly as
 * `whippet check` reports them (decisions 0053 and 0054).
 */
import { mapShadowDiagnostic, type Diagnostic } from "./whippet";
import type { WhipState } from "./workspace";

/**
 * The type errors of a `.whip` file at `.whip` positions. A file with parse errors gets none: they would only
 * repeat the parse error (decision 0053).
 *
 * @example
 * ```ts
 * const all = [...state.compilerDiagnostics, ...typeDiagnostics(state)];
 * ```
 */
export function typeDiagnostics(state: WhipState): Diagnostic[] {
  if (state.file.parseDiagnostics.some((d) => d.severity === "error")) return [];
  const found = [
    ...state.service.getSyntacticDiagnostics(state.shadowName),
    ...state.service.getSemanticDiagnostics(state.shadowName),
  ];
  return found.map((d) => mapShadowDiagnostic(d, state.file)).filter((d): d is Diagnostic => d !== null);
}
