# 0032: No snapshot or action route before milestone 3

**Status:** superseded by [0182](0182-action-endpoint.md) in milestone 5.

The plugin accepts `path` (default `/_whippet`) and `identity` now, as the brief's API shows, but registers no route
at `path` in milestone 1. Snapshots, actions and the browser runtime are milestone 3, and an endpoint without them
would be untested attack surface.

`path` is still validated when `whippet()` is called (an absolute path such as `/_whippet`, no trailing slash), and
the secret length check already applies, so configurations that would break in milestone 3 fail today. A request to
`path` gets Elysia's normal 404 until then.
