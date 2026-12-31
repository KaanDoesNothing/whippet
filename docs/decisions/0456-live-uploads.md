# 0456: Uploads in live actions

**Status:** accepted, 2026-12-30. Item 6 of [0013](0013-nuxt-parity-scope.md) (data and forms).

## Decision

The action endpoint stays JSON ([0182](0182-action-endpoint.md)). Files take a route of their own:

1. **`POST {path}/upload`** (`parse: "none"`), in the action endpoint's order: the origin check (as for actions, even
   with `crossSite: false`), `multipart/form-data`, the body read up to `maxFileSize` plus 16 KB, exactly one field
   `file`, its size, its type from its bytes against `uploads.types`. The file is stored as `tmp/<uuid>`, and the
   answer is `{ token }` with `Cache-Control: no-store`. Refusals are `413` or `415` with
   `refused: "!fileSize" | "!fileType"`.
2. **The token** is `base64url(JSON [key, name, identity, expiry])` and an HMAC under a key for the new purpose
   `"upload"`, valid for one hour and bound to the live `identity(ctx)` ([0103](0103-resolved-context-and-identity.md)),
   so another visitor or session cannot use it.
3. **The template** binds a file input to plain string state: `state file: t.String({ maxLength: 2048 }) = ""` and
   `input(type="file" bind:value={file})`. On `change` of a bound file input, the runtime uploads the file with
   `XMLHttpRequest` (the only browser API with upload progress) and records the promise as the binding. `run()`
   awaits bindings before sending, so the action waits for the upload. A refusal binds the `refused` marker, so the
   action's `parse` shows the field's own message; a network failure binds `""` (required).
4. **The action** calls `form.parse({ avatar: file }, ctx)`: the token is verified, the file read back and checked
   against the field's limits, and `save()` _moves_ it out of `tmp/`, so a token works once.
5. **Progress:** `progress(data-progress-for="<input id>")` gets `value` and `max`, and the input fires
   `whippet:upload-progress` with `{ loaded, total }`.
6. `tmp/` files older than two hours are swept at most every ten minutes, on a later upload.

Field preservation ([0361](0361-own-dom-morph.md)) never writes a value into a file input (browsers throw); a bound
file input is cleared when its state became `""`.

## Size

The upload code is about 0.4 KB gzipped inside the runtime and is not lazy-loaded: the runtime is one served file,
and a second chunk would need its own hashed route. Measured after this change, with other work landing at the same
time: 10 960 bytes gzipped (baseline 10 412). If the budget gets tight, splitting the runtime is the next step.

## Not chosen

- **Base64 in the JSON action:** a third bigger, held in memory, and `live.maxBody` would have to grow for every
  action.
- **`state avatar: upload()`:** `state` schemas must start with `t.` (the parser tells schemas from types by it), so the
  state is a `t.String` and the form's `upload()` field reads it.
