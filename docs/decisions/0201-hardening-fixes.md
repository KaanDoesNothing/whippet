# 0201: Fixes from the security review

**Status:** accepted, 2026-12-30. Follows [0200](0200-security-review.md). Amends [0113](0113-public-files.md),
[0100](0100-key-derivation.md) and [0104](0104-auth-helpers.md).

1. **Static files check the real path for hidden names.** After `realpath`, the path below `public/` must not
   contain a segment starting with `.`. On NTFS with short names on, `ENV~1` opens `.env`, and `realpath` returns
   the long name, so this catches it; it also stops a symbolic link inside `public/` that points at a hidden file.
   The directory's own path may contain hidden names (`~/.cache/site/public` works).
2. **Signature tags must be canonical.** `verify` re-encodes the decoded tag and refuses any other spelling. 43
   base64url characters carry 258 bits for a 256-bit tag, so 4 strings decoded to one tag.
3. **Session cookie values over `MAX_COOKIE_BYTES` are refused** before decoding.
4. **`to`, `from` and `values` are URL attributes.** `values` is a `;`-separated list. Numbers and colours have no
   scheme, so ordinary animation values pass; custom elements that use these names for other data with a
   `word:` prefix would see it blocked, which is acceptable for safety.
5. **The e-mail autolink pattern** excludes `.` from domain labels, so it runs in linear time.
6. **Frontmatter `imports` keys** are escaped in full before being used in a pattern.
7. **`rateLimit` counts IPv6 clients by /64** through the new exported `addressKey(address)`; IPv4 and
   IPv4-mapped addresses count on their own. Apps behind a proxy can apply `addressKey` to the address their proxy
   appends. A /64 is what one subscriber usually gets, so this is the smallest unit an attacker cannot multiply.

No syntax or template behaviour changes.
