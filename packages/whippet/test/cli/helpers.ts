import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** The stand-in for the framework core used by the CLI tests. */
export const FAKE_FRAMEWORK = fileURLToPath(new URL("./fixtures/fake-framework.ts", import.meta.url));

/** The `whippet` bin. */
export const CLI = fileURLToPath(new URL("../../src/cli.ts", import.meta.url));

/** Creates a project in the OS temp folder with `files` (path to content) and returns its folder. */
export function tempProject(files: Readonly<Record<string, string>>): string {
  const root = mkdtempSync(join(tmpdir(), "whippet-cli-"));
  writeFiles(root, files);
  return root;
}

/** Writes `files` under `root`, creating folders. */
export function writeFiles(root: string, files: Readonly<Record<string, string>>): void {
  for (const [path, content] of Object.entries(files)) {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
}

/** Removes a temp project; Windows may still hold a handle for a moment after a child process exits. */
export function removeProject(root: string): void {
  rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}

/** Resolves once `check` returns true, polling every 25 ms, or rejects after `timeout` ms. */
export async function until(check: () => boolean | Promise<boolean>, timeout = 10_000): Promise<void> {
  const end = Date.now() + timeout;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("Timed out waiting for a condition.");
    await Bun.sleep(25);
  }
}

/** Collects the events of a Server-Sent Events stream until `close` is called. */
export function collectEvents(url: string): { events: { event: string; data: string }[]; close: () => void } {
  const events: { event: string; data: string }[] = [];
  const controller = new AbortController();
  void (async () => {
    try {
      const response = await fetch(url, { signal: controller.signal });
      const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buffer += value;
        let end = buffer.indexOf("\n\n");
        while (end !== -1) {
          const block = buffer.slice(0, end);
          buffer = buffer.slice(end + 2);
          const event = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (event !== undefined && data !== undefined) events.push({ event, data });
          end = buffer.indexOf("\n\n");
        }
      }
    } catch {
      // Aborted by `close`.
    }
  })();
  return {
    events,
    close: () => {
      controller.abort();
    },
  };
}
