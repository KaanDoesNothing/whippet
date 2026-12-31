/**
 * Checks of the `@client` section (decisions 0009 and 0261): each `store` line names an imported value once, and
 * in a component without `@server` no client state repeats a prop's name. (With `@server`, the server checks
 * compare every name of the file.) Whether the import really is a `store(...)` needs its type: `whippet check`
 * reports that (WHIP5005).
 */
import type { File } from "../ast";
import { report, type LiveCheck } from "../live/check-server";
import { propLocal } from "../props";

/**
 * Checks `@client` of a file.
 *
 * @example
 * ```ts
 * checkClient({ source, names: fileNames(file), diagnostics: [] }, file);
 * ```
 */
export function checkClient(c: LiveCheck, file: File): void {
  const client = file.client;
  if (client === null) return;
  const seen = new Set<string>();
  for (const line of client.stores) {
    if (seen.has(line.name)) {
      report(c, "WHIP2008", `\`store ${line.name}\` is already declared.`, line.span, "Remove one of the lines.");
    } else if (!c.names.stores.has(line.name)) {
      report(
        c,
        "WHIP2008",
        `\`${line.name}\` is not imported, so it cannot be a store.`,
        line.nameSpan,
        `Import the store from the module that declares it, as in \`@import { ${line.name} } from "../stores/${line.name}"\`.`,
      );
    }
    seen.add(line.name);
  }
  if (file.server !== null) return;
  const props = new Set((file.props?.props ?? []).map((prop) => propLocal(prop.name)));
  for (const state of client.states) {
    if (props.has(state.name) || seen.has(state.name)) {
      report(c, "WHIP2008", `\`${state.name}\` is already declared.`, state.span, "Give one of them another name.");
    }
    seen.add(state.name);
  }
}
