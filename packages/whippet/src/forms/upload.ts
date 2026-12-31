/**
 * Upload fields (decision 0454): `upload({ maxSize, types })` in a form schema, the checks a file must pass, and
 * the {@link ReceivedFile} the form hands to your code. The same field takes a file from a plain form post and an
 * upload token from a live action (decision 0456).
 */
import { t } from "elysia";
import { parseSize, type SizeString } from "../server/size";
import { formSettings } from "./config";
import { allowedType, EXTENSIONS, safeFileName, SNIFF_BYTES, type UploadType } from "./sniff";
import type { UploadStorage } from "./storage";

/**
 * The limits of one upload field. Missing limits come from the app's `uploads` option.
 *
 * @example
 * ```ts
 * const avatar: UploadOptions = { maxSize: "2mb", types: ["image/png", "image/jpeg"] };
 * ```
 */
export interface UploadOptions {
  readonly maxSize?: number | SizeString;
  readonly types?: readonly UploadType[];
}

const UPLOAD = "x-whippet-upload";

/**
 * The type of an `upload()` schema: a string to TypeBox (a token, in a live action), a file to forms.
 *
 * @example
 * ```ts
 * const avatar: UploadSchema = upload({ maxSize: "2mb" });
 * ```
 */
export type UploadSchema = ReturnType<typeof t.String> & { readonly [UPLOAD]: UploadOptions };

/**
 * A field that takes one file. In a plain form post it is the file itself; bound to live state it is the token the
 * browser received for the file it uploaded first (decision 0456). Either way `defineForm` checks the size and the
 * type, read from the file's first bytes, and gives your code a {@link ReceivedFile}.
 *
 * @example
 * ```ts
 * const profile = defineForm(t.Object({ avatar: upload({ maxSize: "2mb", types: ["image/png", "image/jpeg"] }) }));
 * ```
 */
export function upload(options: UploadOptions = {}): UploadSchema {
  // Checked now, so `upload({ maxSize: "2 megs" })` stops the server at startup.
  if (options.maxSize !== undefined) parseSize(options.maxSize, "upload({ maxSize })");
  // A token is a short base64url string; the length limit keeps a forged one cheap to refuse.
  const schema = t.String({ maxLength: 2048 });
  // The marker is a plain JSON-schema keyword, which TypeBox ignores and copies with the schema.
  return Object.assign(schema, { [UPLOAD]: Object.freeze({ ...options }) });
}

/**
 * The limits of an `upload()` schema, or `null` for any other schema.
 *
 * @example
 * ```ts
 * uploadOptions(upload({ maxSize: "1mb" })); // { maxSize: "1mb" }
 * ```
 */
export function uploadOptions(schema: object): UploadOptions | null {
  // Only `upload()` sets this key, always to a frozen UploadOptions; every property of it is optional.
  const value: unknown = Reflect.get(schema, UPLOAD);
  return typeof value === "object" && value !== null ? value : null;
}

/**
 * A file that passed its field's checks.
 *
 * @example
 * ```ts
 * const key = await result.data.avatar.save({ prefix: "avatars" });
 * ```
 */
export interface ReceivedFile {
  /** The sent name, made safe to show (no path, no control characters), with the real type's extension. */
  readonly name: string;
  /** The type read from the file's bytes, never the one the browser claimed. */
  readonly type: UploadType;
  readonly size: number;
  readonly bytes: () => Promise<Uint8Array>;
  /**
   * Stores the file under a new random key and returns the key, which is what you keep in your database. Pass
   * `storage` to use another place than the app's `uploads.storage`.
   */
  readonly save: (options?: { readonly prefix?: string; readonly storage?: UploadStorage }) => Promise<string>;
}

/** The limits a field applies, resolved against the app's defaults. */
export interface Limits {
  readonly maxSize: number;
  readonly types: readonly UploadType[];
}

/**
 * The field's limits, with the app's `uploads` defaults for what it leaves out. A field may lower the app's limits
 * but never raise them.
 *
 * @example
 * ```ts
 * limitsOf({ maxSize: "2mb" }).maxSize; // 2097152
 * ```
 */
export function limitsOf(options: UploadOptions): Limits {
  const app = formSettings();
  const maxSize = options.maxSize === undefined ? app.maxFileSize : parseSize(options.maxSize, "upload({ maxSize })");
  // The app's list is the allow-list of every upload, so live uploads (which reach the upload endpoint before any
  // field is known) and form posts accept the same files. A field narrows it.
  const outside = (options.types ?? []).filter((type) => !app.types.includes(type));
  if (outside.length > 0) {
    throw new TypeError(
      `upload({ types }): ${outside.join(", ")} is not in the app's uploads.types. Add it there as well; that ` +
        `list allows a type for the whole app, and a field may only narrow it.`,
    );
  }
  return { maxSize: Math.min(maxSize, app.maxFileSize), types: options.types ?? app.types };
}

/**
 * Why a file was refused: too large, a type the field does not take, or empty.
 *
 * @example
 * ```ts
 * const issue: FileIssue = { kind: "fileType", limits };
 * ```
 */
export type FileIssue =
  { readonly kind: "fileSize"; readonly limits: Limits } | { readonly kind: "fileType"; readonly limits: Limits };

/** A file and where its bytes come from; `cleanup` removes a temporary copy once the file is saved elsewhere. */
interface Source {
  readonly blob: Blob;
  readonly name: string;
  /** Moves the bytes to `key` in `storage` (for a temporary live upload), or `null` to write them. */
  readonly moveTo: ((storage: UploadStorage, key: string) => Promise<boolean>) | null;
}

function randomKey(prefix: string | undefined, type: UploadType): string {
  const name = `${crypto.randomUUID()}${EXTENSIONS[type]}`;
  return prefix === undefined || prefix === "" ? name : `${prefix.replace(/\/+$/, "")}/${name}`;
}

/**
 * Checks a file against `limits` and wraps it as a {@link ReceivedFile}. The size is checked first (a file over
 * the limit is never read), then the type from the first bytes.
 *
 * @example
 * ```ts
 * const checked = await receiveFile({ blob: file, name: file.name, moveTo: null }, limitsOf({}));
 * ```
 */
export async function receiveFile(source: Source, limits: Limits): Promise<ReceivedFile | FileIssue> {
  const { blob } = source;
  if (blob.size > limits.maxSize) return { kind: "fileSize", limits };
  const head = new Uint8Array(await blob.slice(0, SNIFF_BYTES).arrayBuffer());
  const type = allowedType(head, limits.types);
  if (type === null) return { kind: "fileType", limits };
  return {
    name: safeFileName(source.name, type),
    type,
    size: blob.size,
    bytes: async () => new Uint8Array(await blob.arrayBuffer()),
    async save(options = {}) {
      const storage = options.storage ?? formSettings().storage;
      const key = randomKey(options.prefix, type);
      if (source.moveTo !== null && (await source.moveTo(storage, key))) return key;
      await storage.write(key, new Uint8Array(await blob.arrayBuffer()), type);
      return key;
    },
  };
}

/**
 * Whether a value is a {@link ReceivedFile} rather than a {@link FileIssue}.
 *
 * @example
 * ```ts
 * if (isReceived(checked)) await checked.save();
 * ```
 */
export function isReceived(value: ReceivedFile | FileIssue): value is ReceivedFile {
  return !("kind" in value);
}
