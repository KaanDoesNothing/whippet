/**
 * The `uploads` option of the plugin and what forms need from the app (decisions 0452 and 0453): keys derived from
 * the `secret`, the live identity, and the upload limits. `whippet()` calls {@link configureForms}; like
 * `content()`, forms then use the settings of the app that was created last.
 */
import type { LiveOptions } from "../live/config";
import { aesKeys, hmacKeys, type Keyring } from "../server/keys";
import { pendingUploads, type PendingUploads } from "./pending";
import { parseSize, type SizeString } from "../server/size";
import type { ResolvedContext } from "../session/types";
import { isUploadType, type UploadType } from "./sniff";
import { diskUploads, isInside, type UploadStorage } from "./storage";

/**
 * The plugin's `uploads` option. Size limits are on by default (they protect the server); storing live uploads
 * needs `storage`.
 *
 * @example
 * ```ts
 * defineConfig({ secret, uploads: { storage: diskUploads("data/uploads"), maxFileSize: "4mb" } });
 * ```
 */
export interface UploadsOptions {
  /** Where files go: `diskUploads(dir)`, `s3Uploads(client)` or your own. Default: `data/uploads` on disk. */
  readonly storage?: UploadStorage;
  /** The largest file any field accepts, unless its `upload({ maxSize })` says less. Default `"8mb"`. */
  readonly maxFileSize?: number | SizeString;
  /**
   * The largest form post (`multipart/form-data` or `application/x-www-form-urlencoded`) the app reads, checked
   * from `Content-Length` before the body. Default `"16mb"`.
   */
  readonly maxRequestSize?: number | SizeString;
  /** Types any upload may have unless its field says otherwise. Default: PNG, JPEG, GIF, WebP and AVIF images. */
  readonly types?: readonly UploadType[];
  /**
   * Called before the upload endpoint reads a live upload, with `action: "upload"`; return `false` to refuse it
   * with `429`. Defaults to `live.rateLimit`, so one hook can limit actions and uploads (decision 0482).
   */
  readonly rateLimit?: LiveOptions["rateLimit"];
  /**
   * The most live uploads one visitor (identity and address) may hold before a form saves them; more are refused
   * with `429` until one is saved or its token expires an hour later. `false` turns the cap off. Default `20`.
   */
  readonly maxPending?: number | false;
}

/** The checked settings. */
export interface FormSettings {
  readonly production: boolean;
  readonly formKeys: Promise<Keyring>;
  readonly uploadKeys: Promise<Keyring>;
  readonly identity: (ctx: ResolvedContext) => string;
  readonly storage: UploadStorage;
  readonly maxFileSize: number;
  readonly maxRequestSize: number;
  readonly types: readonly UploadType[];
  /** `uploads.rateLimit`; the plugin falls back to `live.rateLimit`. */
  readonly rateLimit: LiveOptions["rateLimit"];
  readonly pending: PendingUploads;
}

/** Images: the most common upload, and safe to show with `nosniff` and a real image type. */
export const DEFAULT_TYPES: readonly UploadType[] = [
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/avif",
];

let settings: FormSettings | null = null;

/** What {@link configureForms} receives from `whippet()`. */
export interface FormsSetup {
  readonly secret: string | readonly string[];
  readonly production: boolean;
  readonly identity: (ctx: ResolvedContext) => string;
  readonly root: string;
  /** The `public` directory, which must not hold uploads. */
  readonly publicDir: string | null;
  readonly uploads: UploadsOptions | undefined;
}

/**
 * Checks `uploads` and keeps the settings for forms. Throws, in the config error format, for a bad size or type, or
 * an upload directory under `public`.
 *
 * @example
 * ```ts
 * configureForms({ secret, production, identity, root, publicDir: null, uploads: { maxFileSize: "2mb" } });
 * ```
 */
export function configureForms(setup: FormsSetup): FormSettings {
  const uploads = setup.uploads ?? {};
  const types = uploads.types ?? DEFAULT_TYPES;
  for (const type of types) {
    if (!isUploadType(type)) {
      throw new TypeError(
        `whippet: uploads.types: ${JSON.stringify(type)} cannot be recognised from a file's bytes. Use one of the ` +
          `types upload() lists, such as "image/png" or "application/pdf".`,
      );
    }
  }
  const dir = `${setup.root}/data/uploads`;
  if (uploads.storage === undefined && setup.publicDir !== null && isInside(dir, setup.publicDir)) {
    throw new TypeError(`whippet: uploads.storage: data/uploads is inside public. Pass diskUploads(dir) elsewhere.`);
  }
  const maxFileSize = parseSize(uploads.maxFileSize ?? "8mb", "uploads.maxFileSize");
  const maxRequestSize = parseSize(uploads.maxRequestSize ?? "16mb", "uploads.maxRequestSize");
  if (maxFileSize > maxRequestSize) {
    throw new RangeError(
      `whippet: uploads.maxFileSize: it is larger than uploads.maxRequestSize, so no such file could arrive. ` +
        `Raise maxRequestSize or lower maxFileSize.`,
    );
  }
  const maxPending = uploads.maxPending ?? 20;
  if (maxPending !== false && (!Number.isSafeInteger(maxPending) || maxPending < 1)) {
    throw new RangeError(
      `whippet: uploads.maxPending: ${String(maxPending)} must be a whole number of at least 1. Use false to turn ` +
        `the cap off.`,
    );
  }
  settings = {
    rateLimit: uploads.rateLimit,
    pending: pendingUploads(maxPending),
    production: setup.production,
    formKeys: aesKeys(setup.secret, "form"),
    uploadKeys: hmacKeys(setup.secret, "upload"),
    identity: setup.identity,
    storage: uploads.storage ?? diskUploads(dir),
    maxFileSize,
    maxRequestSize,
    types,
  };
  return settings;
}

/**
 * The settings of the app created last. Throws when no app was created, naming what to do.
 *
 * @example
 * ```ts
 * const { storage } = formSettings();
 * ```
 */
export function formSettings(): FormSettings {
  if (settings === null) {
    throw new Error(
      "whippet-lang/forms needs the app's secret: create the app with whippet(config) (or run it with whippet dev) " +
        "before a form keeps values, stores a file or reads an upload token.",
    );
  }
  return settings;
}
