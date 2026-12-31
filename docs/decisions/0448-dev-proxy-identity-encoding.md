# 0448: The dev proxy asks the app for `identity` encoding

**Status:** accepted, 2026-12-30. Found by the DevTools e2e test ([0440](0440-devtools-panel.md)); a fix to
[0120](0120-dev-server-process-model.md).

The dev proxy removed `Accept-Encoding` so the app would answer uncompressed and pages could get the reload script.
Bun's `fetch` then adds its own `Accept-Encoding: gzip, deflate, br, zstd`, the app compressed (0252), `fetch`
decompressed the body but kept `Content-Encoding: br`, and the proxy sent plain HTML labelled Brotli: browsers
failed to load any page of a real project under `whippet dev`. Earlier dev tests used a stand-in framework without
compression, so they did not see it.

The proxy now sends `Accept-Encoding: identity`. Covered by the DevTools e2e test, which loads the todo example
through `whippet dev` in Chromium.
