# 0459: Gaps found while building forms and data

**Status:** open, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms). Raised, not decided.

1. **`app/api` routes get bodies Elysia already parsed.** A multipart post to a file route is read whole by Elysia
   before the handler runs; only the `Content-Length` guard ([0453](0453-form-post-limits.md)) limits it, and chunked
   posts reach Bun's 128 MB default. Option: register file routes with a parse hook that leaves form posts unread, so
   `form.parse(request)` streams them with its limit.
2. **Files and the storage layer.** `whippet-lang/storage` stores strings; uploads have `UploadStorage`
   ([0455](0455-upload-storage-and-serving.md)). If the storage layer grows a binary driver, `uploads.storage` should
   accept a mount name.
3. **Builds do not carry `app/db/migrations`.** A `whippet build` or `--compile` output has no migrations, so
   `migrate: "always"` in a bare `dist/` finds none. The build should copy or embed them.
4. **`state` schemas must start with `t.`.** `upload()` cannot be a live state's schema
   ([0456](0456-live-uploads.md)).
5. **A `pattern` in an `app/api` params schema answered 404 for matching values** (`t.String({ pattern })` on
   `[key].ts`, for keys like `4f1c-….png`). The example uses `maxLength` and lets `serveUpload` check the key. The
   coercing params validator deserves a look.
6. **No rate limit on uploads.** The upload endpoint has no hook like `live.rateLimit`, so a visitor can fill `tmp/`
   until the sweep. A `uploads.rateLimit` hook, or `live.rateLimit` called with `action: "upload"`, is the next step.
7. **`server/size.ts`** was written by this work while the real-time work started using a module of that name; the
   API (`parseSize(value, option)`, `SizeString`) is what both use. Check no second copy survives the merge.

## Closed

Items 1, 3, 5 and 6 are closed by [0480](0480-body-limit-of-server-routes.md), [0483](0483-migrations-in-builds.md),
[0481](0481-params-pattern-404.md) and [0482](0482-upload-rate-limit-and-pending-cap.md).
