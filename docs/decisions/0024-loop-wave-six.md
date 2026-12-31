# 0024: Firefox and WebKit, action endpoint errors, slot checks and OpenTelemetry metrics

**Status:** accepted, 2027-01-01. The improvement loop continues.

1. **Cross-browser tests:** every browser test runs in Chromium only (0809 notes this for streaming), so Firefox and
   Safari's engine (WebKit) are untested. CI runs the browser suites in Firefox and WebKit too, and bugs they find
   in the runtime, navigation, morph, dialogs or streaming are fixed.
2. **Small correctness gaps:** an error that escapes the action endpoint (a throwing `rateLimit` or `identity`
   hook) answers the action's JSON, not the HTML error page (0840); WHIP3003, slot names checked across files, is
   reported by `whippet check` (0835).
3. **OpenTelemetry API metrics and baggage:** the bridge (0830) records traces only; metrics made through
   `@opentelemetry/api` join Whippet's metrics and its Prometheus endpoint, and baggage propagates (0832).

Each lands as its own pull request, merged when CI is green. Nothing is deployed.
