/**
 * `whippet-lang/forms`: forms that work with and without JavaScript, with one `t` schema (decisions 0450 to
 * 0456), and file uploads with size and type limits.
 *
 * @example
 * ```ts
 * import { t } from "elysia";
 * import { defineForm, upload } from "whippet-lang/forms";
 *
 * export const profile = defineForm(t.Object({ name: t.String({ maxLength: 100 }), avatar: upload({ maxSize: "2mb" }) }));
 * ```
 */
export { defineForm, FORM_ERROR } from "./form";
export type { Form, FormInput, FormOptions, FormResult, FormValues, TObject } from "./form";
export type { Submitted } from "./flash";
export { defaultMessage } from "./messages";
export type { FieldIssue, FormMessages, IssueKind, Message } from "./messages";
export { upload } from "./upload";
export type { ReceivedFile, UploadOptions, UploadSchema } from "./upload";
export type { UploadType } from "./sniff";
export { diskUploads, s3Uploads } from "./storage";
export type { UploadStorage } from "./storage";
export type { UploadsOptions } from "./config";
export { serveUpload } from "./serve";
export type { ServeUploadOptions } from "./serve";
