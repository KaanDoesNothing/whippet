# 0415: Runtime config from the environment

**Status:** accepted, 2026-12-30. Security-relevant.

`runtimeConfig: { apiSecret: "", public: { apiBase: "/api" } }` holds defaults. At startup each leaf is replaced by
its environment variable when that is set: `WHIPPET_` plus the key path in UPPER_SNAKE_CASE, levels joined by `_`
(`apiSecret` is `WHIPPET_API_SECRET`, `public.apiBase` is `WHIPPET_PUBLIC_API_BASE`): Nuxt's mapping with Whippet's
prefix. Only keys that exist in the defaults are read, so an unrelated `WHIPPET_*` variable changes nothing. A
variable may also replace a whole object with JSON.

Values are converted to the type of their default: numbers must be finite, booleans `true`, `false`, `1` or `0`,
arrays and objects JSON; anything else stops startup with `whippet: runtimeConfig.<path>: WHIPPET_X="..." is not a
number. ...`. Values must be JSON (no functions, dates or `Infinity`). A key whose variable is one Whippet reads
itself (`WHIPPET_SECRET`, `WHIPPET_BUILD_ID`, `WHIPPET_PRERENDER`, `WHIPPET_SHUTDOWN_TIMEOUT`, `WHIPPET_STATIC`) is an
error, so `runtimeConfig.secret` can never pick up the signing secret.

The result is deeply frozen. It is `ctx.config` in requests and `runtimeConfig()` from `whippet-lang/config`
elsewhere. Types come from declaration merging, like `Context` and `Session`: the app augments `RuntimeConfig` and
`PublicRuntimeConfig` in `whippet-lang`.
