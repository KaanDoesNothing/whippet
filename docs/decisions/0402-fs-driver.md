# 0402: The file system driver encodes keys into safe names

**Status:** accepted, 2026-12-30. Security-relevant.

One file per key under `base`, with `:` segments as folders. Each segment is encoded: `a-z`, `0-9` and `-` stay,
every other byte becomes `_` and two lowercase hex digits, and a segment that is a Windows device name (`con`, `nul`,
`com1`, ...) gets its first letter escaped. Value files end in `.v`; folders have no extension, so the key `a` and
the keys under `a:` never collide.

Every key is safe by construction: no `..`, no absolute path, no drive letter, no reserved name, and two keys that
differ only in case never share a file on a case-insensitive disk (`A` is `_41`). A check that the resolved path
stays under `base` is kept as defense in depth. Very long keys can exceed the platform's path limit; the write then
fails with the file system's error.

The first line of each file is the expiry (`-` for none); the rest is the value. Writes go to a temporary file that
is renamed, so a reader never sees half a value. Expired files are deleted when read.
