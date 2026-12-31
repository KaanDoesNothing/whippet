// app/report.ts: storage outside a request, such as in a task
import { storage } from "whippet-lang/storage";

export async function recentKeys(): Promise<string[]> {
  // storage("data") sees the keys under data: without the prefix.
  return storage("data").keys();
}
