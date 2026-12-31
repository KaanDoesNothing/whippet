import { defineTask } from "../../../../../src/tasks/task";

/** Resolves when the test calls `release()`, so a test can hold the task running. */
let release: (() => void) | null = null;

export function releaseSlow(): void {
  release?.();
}

export default defineTask({
  run: () =>
    new Promise<string>((done) => {
      release = () => {
        done("slow done");
      };
    }),
});
