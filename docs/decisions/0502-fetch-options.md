# 0502: Options of a `fetch` line

**Status:** accepted, 2026-12-30. Part of [0014](0014-static-spa-and-client-fetch.md)'s addition. Checked against
the documentation of Nuxt 3's `useFetch`.

| Option        | Default                       | Whippet's meaning                                                                   |
| ------------- | ----------------------------- | ----------------------------------------------------------------------------------- |
| `server`      | `true`                        | `false`: the server renders `pending`, the browser fetches after load.              |
| `lazy`        | `false`                       | `true`: the server does not wait; the page renders `pending`, the browser fetches.  |
| `immediate`   | `true`                        | `false`: no request until `refresh()` or a change of the URL's inputs; not pending. |
| `key`         | `<component id>#<name>#<url>` | The payload key.                                                                    |
| `pick`        | all fields                    | Fields kept, of the object or of each array item, on the server and in the browser. |
| `default`     | `null`                        | `data` before the first answer and after an error (a value, not Nuxt's factory).    |
| `dedupe`      | `"cancel"`                    | What `refresh()` does while a request runs. A changed URL always cancels.           |
| `headers`     | none                          | Extra headers; `accept: application/json` is always sent.                           |
| `credentials` | `"same-origin"`               | See [0507](0507-fetch-origins-and-credentials.md).                                  |

The options are evaluated where the fetch runs (on the server, then in the browser), so they may read client state;
only the names are fixed. The compiler checks them like transition options: an object literal, plain names from the
list, and literal values of `server`, `lazy`, `immediate`, `dedupe`, `credentials` and `pick` from their sets
(**WHIP3025**). `whippet check` types the rest, such as `default` against the data's type.

## Raised

In Nuxt, `lazy` only decides whether client-side navigation waits for the fetch; the server still awaits it.
Whippet's navigation always loads server HTML, so that distinction does not exist, and the lead's addition asks for
"render immediately with pending". So `lazy: true` and `server: false` behave the same on the server here;
`server: false` additionally means the URL is never computed on the server. If streaming rendering arrives, `lazy`
should become "start on the server, finish in the browser".
