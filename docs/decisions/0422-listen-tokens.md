# 0422: Listen tokens

**Status:** accepted, 2026-12-30.

The root of a listening component carries `data-w-listen="<token>"` next to its snapshot. The token is
`base64url(JSON{c,k,u,b,x,l}) + "." + base64url(HMAC-SHA-256)`: component id, topics, identity, build id, expiry
(`live.expiry` from now) and the hub's last event id at render time.

- **Signed with the snapshot keys over `"push." + payload`.** A snapshot signs its base64url payload, which always
  starts with `ey`, so neither can pass as the other (tested both ways). This avoids a new HKDF purpose and a new
  field in `LiveConfig`; a separate purpose would be equally sound.
- **Renewed with every render.** Action and refresh responses carry `listen` (a token, or `null` when the topics
  became empty), and the runtime updates the attribute, so an active page's token lives as long as its snapshot.
  The push script reads the attributes when it (re)connects.
- **`l`** lets a stream opened after the render replay what was published in between (0423), closing the gap
  between rendering the page and opening its stream.
- Not encrypted: topic names are readable in the page, like snapshot state. Do not put secrets in topic names.
