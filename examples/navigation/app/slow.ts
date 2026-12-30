/** Resolves to `true` after `ms` milliseconds, so a page takes long enough to show the progress bar. */
export async function slowly(ms: number): Promise<boolean> {
  await Bun.sleep(ms);
  return true;
}
