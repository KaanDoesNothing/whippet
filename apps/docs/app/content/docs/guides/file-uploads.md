---
title: File uploads
description: "upload() fields with size and type limits read from the bytes, safe names, storage on disk or S3, progress in live forms, and safe serving."
imports:
  Callout: ../../../components/Callout.whip
  Snippet: ../../../components/Snippet.whip
---

An `upload()` field in a `defineForm` schema takes one file, with a size limit and a list of types. The type is read from the file's first bytes, never from its name, so a page renamed to `cat.png` is refused. The same field works in a plain `multipart/form-data` post and in a live action, where the file uploads as soon as it is chosen and shows its progress.

::Snippet(file="examples/site/app/components/AvatarForm.whip")

## How it works

**Without JavaScript** the browser posts the file with the form. The server route parses it with the form, and `save()` stores it under a new random key:

::Snippet(file="examples/site/app/api/avatar.ts")

**With JavaScript** the action endpoint takes JSON, which cannot carry a file. So the browser posts the chosen file to `/_whippet/upload` first. That endpoint checks it against the app's `uploads` limits, keeps it under `tmp/` and answers a token signed for the visitor. The bound state (a plain `t.String()`) holds the token, the next action waits for the upload to finish, and `avatar.parse({ avatar: file }, ctx)` checks the token against the visitor and turns it back into the file. A token is valid for an hour and works once: `save()` moves the file out of `tmp/`.

Either way your code gets a `ReceivedFile`: `name` (the sent name made safe to show, with the real type's extension), `type` (read from the bytes), `size`, `bytes()` and `save({ prefix?, storage? })`, which returns the key to keep in your database.

### Progress

While a live upload runs, the runtime sets `value` and `max` of every `progress(data-progress-for="<input id>")` and fires `whippet:upload-progress` on the input, with `{ loaded, total }` in bytes.

## Options

The app's `uploads` option is the allow-list of every upload; a field may narrow it, never widen it.

| Option           | Type                    | Default                     | Example                                 |
| ---------------- | ----------------------- | --------------------------- | --------------------------------------- |
| `storage`        | `UploadStorage`         | `diskUploads("data/uploads")` | `s3Uploads(new S3Client({ bucket }))`  |
| `maxFileSize`    | bytes or `"8mb"`        | `"8mb"`                     | `"2mb"`                                 |
| `maxRequestSize` | bytes or `"16mb"`       | `"16mb"`                    | `"4mb"`                                 |
| `types`          | `UploadType[]`          | PNG, JPEG, GIF, WebP, AVIF  | `["image/png", "application/pdf"]`     |
| `rateLimit`      | `(info) => boolean`     | `live.rateLimit`            | `({ ctx }) => bucket.take(ctx.session.id)` |
| `maxPending`     | number or `false`       | `20`                        | `5`                                     |

`upload({ maxSize, types })` takes the same size and types for one field. The types are `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/avif`, `application/pdf`, `application/zip`, `audio/mpeg`, `audio/wav`, `audio/ogg`, `video/mp4`, `video/webm`, `text/plain` and `text/csv`. SVG and HTML are not on the list: both can carry scripts.

Storage is an object with `write`, `read`, `delete` and `move`. `diskUploads(dir)` keeps files in a folder, which must not be inside `public`; `s3Uploads(client)` uses Bun's built-in S3 client and writes private objects.

## Serving uploads

Never put uploads in `public`. Serve them through a route with `serveUpload(key)`, after checking that the visitor may see the file:

::Snippet(file="examples/site/app/api/avatars/[key].ts")

The answer has the stored type, `X-Content-Type-Options: nosniff`, a sandboxing `Content-Security-Policy`, `Cross-Origin-Resource-Policy: same-origin`, and `Content-Disposition: attachment` for everything but images, so no upload runs as a page of your site.

## Security

- **Size.** A form post over `maxRequestSize` is refused from its `Content-Length` before it is read; the upload endpoint stops reading at `maxFileSize`. A file over its field's `maxSize` is refused before its bytes are read.
- **Type.** Read from the first bytes. Text must be valid UTF-8 without NUL bytes and must not start like markup.
- **Names.** Files are stored under random keys. The sent name is only shown: paths, control and bidirectional characters and names Windows reserves are removed, and its extension is replaced by the real one.
- **Tokens.** Signed with a key derived from the app's `secret`, tied to the visitor's identity, valid for an hour. A token of another visitor or session is refused.
- **Cross-site.** The upload endpoint checks the origin like the action endpoint.
- **Rate.** `uploads.rateLimit` (or `live.rateLimit` when it is not set) is called with `action: "upload"` before the endpoint reads the body. Return `false` to answer `429`.
- **Pending files.** One visitor (identity and address) may hold `maxPending` live uploads that no form has saved yet. More are refused with `429` and nothing is stored, until a form saves one or its token expires.

## Limits

- One file per field. For several, use several fields.
- `maxPending` is counted in each process; several processes each allow that many.
- Files are read into memory once they pass the size check, so keep `maxFileSize` to what your server can hold per request.
- Abandoned live uploads are deleted from `tmp/` after two hours, on a later upload, by storages that have `sweep` (`diskUploads` does). Give an S3 bucket a lifecycle rule for `tmp/`.
