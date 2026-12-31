/**
 * Where uploaded files are kept (decision 0455): an interface of four calls, a local directory and an S3 bucket
 * through `Bun.S3Client`. Keys are made by Whippet (a random id and the extension of the sniffed type), so no
 * visitor ever chooses a path.
 */
import { mkdir, readdir, rename, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

/**
 * A place to keep uploaded files. Keys are `/`-separated, such as `avatars/4f1c….png`.
 *
 * @example
 * ```ts
 * const memory = new Map<string, Uint8Array>();
 * const storage: UploadStorage = {
 *   write: async (key, bytes) => void memory.set(key, bytes),
 *   read: async (key) => memory.get(key) ?? null,
 *   delete: async (key) => void memory.delete(key),
 *   move: async (from, to) => void (memory.set(to, memory.get(from)!), memory.delete(from)),
 * };
 * ```
 */
export interface UploadStorage {
  write(key: string, bytes: Uint8Array, type: string): Promise<void>;
  /** The file, or `null` when there is none under `key`. */
  read(key: string): Promise<Blob | null>;
  delete(key: string): Promise<void>;
  move(from: string, to: string): Promise<void>;
  /** Deletes files under `prefix` older than `age` seconds; temporary live uploads are swept with it. */
  sweep?(prefix: string, age: number): Promise<void>;
}

/** Keys are made of letters, digits, `-`, `_` and `.`, in `/`-separated parts that are not `.` or `..`. */
const KEY = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[\w.-]+(?:\/[\w.-]+)*$/;

/**
 * Throws unless `key` is a safe storage key; the check that keeps {@link diskUploads} inside its directory.
 *
 * @example
 * ```ts
 * checkKey("avatars/a1.png"); // fine
 * checkKey("../secret"); // throws
 * ```
 */
export function checkKey(key: string): string {
  if (key.length > 512 || !KEY.test(key)) {
    throw new TypeError(
      `${JSON.stringify(key)} is not a storage key. Use letters, digits, "-", "_" and "." in "/"-separated parts.`,
    );
  }
  return key;
}

/**
 * Files in a local directory. Relative paths are relative to the project root (the working directory). Keep it
 * outside `public`: uploads are served through {@link serveUpload} with safe headers, never as static files.
 *
 * @example
 * ```ts
 * // whippet.config.ts
 * export default defineConfig({ secret, uploads: { storage: diskUploads("data/uploads") } });
 * ```
 */
export function diskUploads(dir: string): UploadStorage {
  const root = resolve(dir);
  const path = (key: string): string => {
    const full = join(root, ...checkKey(key).split("/"));
    // `checkKey` already refuses `..`; this is the second lock on the door.
    if (!full.startsWith(root + sep)) throw new TypeError(`${key} is outside the upload directory.`);
    return full;
  };
  return {
    async write(key, bytes) {
      const full = path(key);
      await mkdir(dirname(full), { recursive: true });
      // Written next to its place and renamed, so a reader never sees half a file.
      const partial = `${full}.${crypto.randomUUID()}.part`;
      await Bun.write(partial, bytes);
      await rename(partial, full);
    },
    async read(key) {
      const file = Bun.file(path(key));
      return (await file.exists()) ? file : null;
    },
    async delete(key) {
      await rm(path(key), { force: true });
    },
    async move(from, to) {
      const target = path(to);
      await mkdir(dirname(target), { recursive: true });
      await rename(path(from), target);
    },
    async sweep(prefix, age) {
      const dir = path(prefix);
      const names = await readdir(dir).catch(() => []);
      const before = Date.now() - age * 1000;
      for (const name of names) {
        const full = join(dir, name);
        const info = await stat(full).catch(() => null);
        if (info !== null && info.isFile() && info.mtimeMs < before) await rm(full, { force: true });
      }
    },
  };
}

/**
 * Files in an S3-compatible bucket through Bun's built-in client. Credentials come from the client you pass, or
 * from `S3_*` / `AWS_*` environment variables when you pass none. Objects are written private; serve them through
 * {@link serveUpload} or a presigned URL.
 *
 * @example
 * ```ts
 * import { S3Client } from "bun";
 * uploads: { storage: s3Uploads(new S3Client({ bucket: "my-app-uploads" })) }
 * ```
 */
export function s3Uploads(client: Bun.S3Client = new Bun.S3Client()): UploadStorage {
  return {
    async write(key, bytes, type) {
      await client.write(checkKey(key), bytes, { type, acl: "private" });
    },
    async read(key) {
      const file = client.file(checkKey(key));
      return (await file.exists()) ? file : null;
    },
    async delete(key) {
      await client.delete(checkKey(key));
    },
    async move(from, to) {
      // S3 has no rename: copy through this server, then delete. Uploads are small enough for that.
      const file = client.file(checkKey(from));
      await client.write(checkKey(to), file, { acl: "private" });
      await client.delete(from);
    },
  };
}

/**
 * Whether `dir` is inside `publicDir`, where the static file server would hand uploads out unchecked.
 *
 * @example
 * ```ts
 * isInside("public/uploads", "public"); // true
 * ```
 */
export function isInside(dir: string, publicDir: string): boolean {
  const path = relative(resolve(publicDir), resolve(dir));
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}
