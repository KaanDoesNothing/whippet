# 0410: Route rule patterns and precedence

**Status:** accepted, 2026-12-30.

`routeRules` keys are paths: a literal segment, `*` or `:name` for one segment, and a final `**` for the rest of the
path, including nothing (`/blog/**` matches `/blog`). `**` elsewhere, or a key that does not start with `/`, stops
startup. A trailing slash in the request is ignored.

Every matching rule applies, merged from least to most specific, so the most specific rule wins each setting it
names and broader rules fill in the rest. Order: more literal segments first, then a pattern without `**` over one
with it, then fewer `*`; ties go by text, so the order never depends on the order of keys in the config. `headers`
merge per name; `cache: false` and `cors: false` turn off what a broader rule turned on.

With i18n, a rule also covers the same path under each locale prefix: rules match the path without its prefix, then
the path as requested on top. Unknown settings are errors naming the pattern and the known settings. `ssr` is refused
with an explanation: Whippet always renders on the server and has no client-only rendering to switch to.
