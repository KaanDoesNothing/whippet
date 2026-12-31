/**
 * The example's components are the ones `whippet ui add --all` writes today, so the example shows the port as it
 * is. When a component of the registry changes, run `whippet ui add --all --overwrite` in this folder.
 */
import { expect, test } from "bun:test";
import { join } from "node:path";
import { planFiles } from "../../../packages/whippet/src/cli/ui/add";
import { builtInRegistry, resolveItems } from "../../../packages/whippet/src/cli/ui/registry";

test("app/components/ui matches the built-in registry", async () => {
  const source = builtInRegistry();
  const items = await resolveItems(
    source,
    (await source.list()).map((entry) => entry.name),
  );
  const files = planFiles(join(import.meta.dir, ".."), "app/components/ui", items);
  expect(files.filter((file) => file.state !== "same").map((file) => file.path)).toEqual([]);
});
