/**
 * The `.whip` loader for `bun test` run inside this package (its `bunfig.toml`). The tests are written for the
 * repository root as the project root, as CI and the root `bunfig.toml` run them: component ids, scoped style hashes
 * and fixtures outside the package (the examples) all depend on it. Rooting the loader there makes the two
 * working directories give the same results (decision 0767).
 */
import { plugin } from "bun";
import { join } from "node:path";
import { whippetPlugin } from "../src/bun";

void plugin(whippetPlugin({ root: join(import.meta.dir, "../../..") }));
