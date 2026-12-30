/**
 * The scope names the `.whip` TextMate grammar assigns, read from the grammar itself so the editor page's list
 * for theme authors cannot drift from the grammar. Scopes the grammar borrows from TypeScript, CSS and HTML are
 * left out: themes already style those.
 */
import grammar from "vscode-whippet/syntaxes/whip.tmLanguage.json";

/** Collects every `name` and `contentName` string anywhere in a grammar object. */
function collect(value: unknown, into: Set<string>): void {
  if (Array.isArray(value)) {
    for (const item of value as unknown[]) collect(item, into); // `isArray` narrows to any[].
    return;
  }
  if (typeof value !== "object" || value === null) return;
  for (const [key, child] of Object.entries(value)) {
    if ((key === "name" || key === "contentName") && typeof child === "string") {
      for (const scope of child.split(/\s+/)) into.add(scope);
    } else collect(child, into);
  }
}

/**
 * Whippet's own scopes, sorted: those ending in `.whip`, without the `meta.*` region scopes.
 *
 * @example
 * grammarScopes.includes("entity.name.tag.whip"); // true
 */
export const grammarScopes: readonly string[] = (() => {
  const scopes = new Set<string>();
  collect(grammar.repository, scopes);
  // `meta.*` scopes only mark regions; themes rarely color them.
  return [...scopes].filter((scope) => scope.endsWith(".whip") && !scope.startsWith("meta.")).sort();
})();
