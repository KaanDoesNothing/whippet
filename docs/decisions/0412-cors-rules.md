# 0412: CORS rules and the cross-site check

**Status:** accepted, 2026-12-30. Security-relevant.

`cors: true` allows any origin without credentials: `Access-Control-Allow-Origin: *`. Options: `origin` (a list of
exact origins), `methods`, `allowHeaders` (default: the ones the preflight asks for), `exposeHeaders`, `credentials`
and `maxAge`. `credentials: true` with `origin: "*"` stops startup: reflecting any origin with credentials would let
every site read signed-in responses. A preflight (`OPTIONS` with `Origin` and `Access-Control-Request-Method`) is
answered `204` before routing; from an origin not in the list it gets no CORS headers, so the browser refuses. Listed
origins get `Vary: Origin`.

**CORS does not relax the cross-site check (0102).** A cross-origin `POST` to a `cors` route is still refused unless
`crossSite.allowOrigins` names the origin. CORS controls who may _read_ responses; the cross-site check stops requests
from other sites that _change state_. Turning one on must not quietly turn the other off.
