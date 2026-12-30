/**
 * Compile time per phase (parse, analyze, generate) for each admin template, to see where compile time goes
 * (decision 0250). Not part of `bench:check`: the phases are internal and their split changes as the compiler grows.
 *
 *   bun bench/phases.ts                     every admin template
 *   bun bench/phases.ts path/to/File.whip   one template
 *
 * For a profile of one phase, run a loop of it under `bun --cpu-prof` (see docs/decisions/0250).
 */
import { join, relative } from "node:path";
import { analyze } from "../packages/whippet/src/compiler/analyze";
import { generate } from "../packages/whippet/src/compiler/codegen";
import { parse } from "../packages/whippet/src/compiler/parser";

const root = join(import.meta.dir, "..");

/** Median microseconds per call of `op` over five rounds of 100 ms. */
function median(op: () => unknown): number {
  for (let i = 0; i < 20; i++) op();
  const rounds: number[] = [];
  for (let round = 0; round < 5; round++) {
    let calls = 0;
    const start = Bun.nanoseconds();
    while (Bun.nanoseconds() - start < 100_000_000) {
      op();
      calls++;
    }
    rounds.push((Bun.nanoseconds() - start) / calls / 1e3);
  }
  rounds.sort((a, b) => a - b);
  return rounds[2] ?? Number.NaN;
}

const files =
  process.argv[2] === undefined
    ? await Array.fromAsync(new Bun.Glob("examples/admin/views/**/*.whip").scan({ cwd: root }))
    : [process.argv[2]];

console.log("file".padEnd(48), "parse µs".padStart(10), "analyze µs".padStart(11), "generate µs".padStart(12));
for (const file of files.map((name) => relative(root, join(root, name)).replaceAll("\\", "/"))) {
  const source = await Bun.file(join(root, file)).text();
  const parsed = parse(source, file);
  const options = { name: "Bench", id: file, filename: file, dev: false };
  const row = [
    median(() => parse(source, file)),
    median(() => analyze(parsed.file, source, file)),
    median(() => generate(parsed.file, options)),
  ];
  console.log(file.padEnd(48), ...row.map((value, i) => value.toFixed(0).padStart(i === 0 ? 10 : i === 1 ? 11 : 12)));
}
