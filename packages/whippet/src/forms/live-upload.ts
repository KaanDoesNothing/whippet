/**
 * Uploads for live actions (decision 0456). The action endpoint takes JSON, which cannot carry files, so the
 * browser first posts the file to `<path>/upload`. The endpoint checks it against the app's `uploads` limits,
 * keeps it under `tmp/` and answers a token signed for the visitor's identity. The bound state holds the token, and
 * the field's `upload()` check in the action turns it back into the file.
 */
import { sign, verify } from "../server/keys";
import type { LiveOptions } from "../live/config";
import type { ResolvedContext } from "../session/types";
import { readLimited } from "./body";
import { formSettings } from "./config";
import { allowedType, SNIFF_BYTES } from "./sniff";

/** How long a token is valid: long enough to fill in the rest of a form. */
const TOKEN_SECONDS = 60 * 60;
/** Temporary files older than this are deleted on a later upload. */
const KEEP_SECONDS = 2 * TOKEN_SECONDS;
/** Multipart framing around one file: boundaries and part headers. */
const OVERHEAD = 16 * 1024;
const TMP = "tmp";

/**
 * What a token says, once its signature is checked.
 *
 * @example
 * ```ts
 * const token: UploadToken = { key: "tmp/4f1c…", name: "me.png", user: "guest", expires: 1767225600 };
 * ```
 */
export interface UploadToken {
  readonly key: string;
  readonly name: string;
  readonly user: string;
  readonly expires: number;
}

/**
 * The value the browser binds when an upload was refused: the action's check then reports the field's own message
 * ("Choose a file smaller than 2 MB.") instead of "required".
 *
 * @example
 * ```ts
 * REFUSED.fileSize; // "!fileSize"
 * ```
 */
export const REFUSED = { fileSize: "!fileSize", fileType: "!fileType" } as const;

/**
 * Signs a token for a stored temporary file.
 *
 * @example
 * ```ts
 * const token = await issueToken({ key: "tmp/a", name: "me.png", user: "guest", expires: now + 3600 });
 * ```
 */
export async function issueToken(token: UploadToken): Promise<string> {
  const body = Buffer.from(JSON.stringify([token.key, token.name, token.user, token.expires])).toString("base64url");
  return `${body}.${await sign(await formSettings().uploadKeys, body)}`;
}

/**
 * Checks a token's signature, expiry and identity (the visitor's, as live actions compute it), and returns what it
 * says, or `null`.
 *
 * @example
 * ```ts
 * const token = await readToken(value, ctx);
 * if (token === null) return fail({ avatar: "Choose the file again." });
 * ```
 */
export async function readToken(value: string, ctx: ResolvedContext): Promise<UploadToken | null> {
  const [body, tag, extra] = value.split(".");
  if (body === undefined || tag === undefined || extra !== undefined) return null;
  const settings = formSettings();
  if (!(await verify(await settings.uploadKeys, body, tag))) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!Array.isArray(parsed)) return null;
  const [key, name, user, expires] = parsed as unknown[];
  if (typeof key !== "string" || typeof name !== "string" || typeof user !== "string") return null;
  if (typeof expires !== "number" || expires <= Date.now() / 1000) return null;
  if (user !== settings.identity(ctx)) return null;
  return { key, name, user, expires };
}

function json(body: unknown, status: number): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

let lastSweep = 0;

/**
 * What the upload endpoint needs besides the request (decision 0482).
 *
 * @example
 * ```ts
 * const options: UploadEndpointOptions = { crossSite, rateLimit: live.rateLimit, address: "203.0.113.9" };
 * ```
 */
export interface UploadEndpointOptions {
  readonly crossSite: (request: Request) => Response | undefined;
  /** `uploads.rateLimit`, else `live.rateLimit`, called with `action: "upload"`. */
  readonly rateLimit: LiveOptions["rateLimit"];
  /** The client's address, part of the owner of pending uploads; `null` when unknown (an in-process request). */
  readonly address: string | null;
}

/**
 * Answers `POST <path>/upload`: one file in a `file` field of a multipart body. The order of checks is the action
 * endpoint's (decision 0182): origin, rate limit, size, content type, then the file's type from its bytes. A
 * visitor holding `uploads.maxPending` unsaved uploads is refused with `429` (decision 0482).
 *
 * @example
 * ```ts
 * app.post(`${path}/upload`, ({ request, whippet }) => handleUpload(request, whippet, options), { parse: "none" });
 * ```
 */
export async function handleUpload(
  request: Request,
  ctx: ResolvedContext,
  options: UploadEndpointOptions,
): Promise<Response> {
  if (options.crossSite(request) !== undefined) return json({ error: "Cross-site request refused." }, 403);
  // Before a byte of the body is read, like the action endpoint's hook (decision 0482).
  const allowed = options.rateLimit?.({ request, ctx, component: "", action: "upload" }) ?? true;
  if (!(await allowed)) return json({ error: "Too many uploads. Try again later." }, 429);
  const settings = formSettings();
  const type = request.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\s*;/i.test(type)) return json({ error: "Send the file as multipart/form-data." }, 400);
  const bytes = await readLimited(request, settings.maxFileSize + OVERHEAD);
  if (bytes === null) return json({ error: "The file is too large.", refused: REFUSED.fileSize }, 413);
  let data: FormData;
  try {
    data = await new Response(bytes, { headers: { "content-type": type } }).formData();
  } catch {
    return json({ error: "The body is not multipart/form-data." }, 400);
  }
  const files = data.getAll("file");
  const file = files[0];
  if (files.length !== 1 || !(file instanceof File) || [...data.keys()].length !== 1) {
    return json({ error: "Send exactly one file, in a field named file." }, 400);
  }
  if (file.size > settings.maxFileSize) {
    return json({ error: "The file is too large.", refused: REFUSED.fileSize }, 413);
  }
  const head = new Uint8Array(await file.slice(0, SNIFF_BYTES).arrayBuffer());
  const sniffed = allowedType(head, settings.types);
  if (sniffed === null) return json({ error: "This type of file is not accepted.", refused: REFUSED.fileType }, 415);

  const user = settings.identity(ctx);
  const key = `${TMP}/${crypto.randomUUID()}`;
  const expires = Math.floor(Date.now() / 1000) + TOKEN_SECONDS;
  // Checked before the file is stored, so a refused upload leaves nothing under tmp/.
  if (!(await settings.pending.take(JSON.stringify([user, options.address]), key, expires))) {
    return json({ error: "Too many files waiting for their form. Send the form, or try again later." }, 429);
  }
  try {
    await settings.storage.write(key, new Uint8Array(await file.arrayBuffer()), sniffed);
  } catch (error) {
    await settings.pending.release(key);
    throw error;
  }
  const now = Date.now();
  // Abandoned uploads (a form never sent) are cleared at most every ten minutes, on a later upload.
  if (settings.storage.sweep !== undefined && now - lastSweep > 10 * 60 * 1000) {
    lastSweep = now;
    void settings.storage.sweep(TMP, KEEP_SECONDS).catch(() => undefined);
  }
  const token = await issueToken({ key, name: file.name, user, expires });
  return json({ token }, 200);
}
