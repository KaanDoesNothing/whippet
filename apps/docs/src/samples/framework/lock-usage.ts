import { lock } from "whippet-lang/storage";

declare function rebuildSearchIndex(options: { fence: number; signal: AbortSignal }): Promise<number>;

// Only one process rebuilds at a time; the others skip, or wait up to 10 seconds with `wait: "10s"`.
const result = await lock("search:rebuild", (hold) => rebuildSearchIndex(hold), { ttl: "1m" });

if (result.acquired) console.log(`indexed ${String(result.value)} pages`);
else console.log("another process is rebuilding the index");
