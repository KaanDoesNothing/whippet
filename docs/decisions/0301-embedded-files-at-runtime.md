# 0301: The executable copies its embedded files to the temp folder at startup

**Status:** accepted, 2026-12-30. Part of [0300](0300-single-file-executable.md).

## The problem

Bun serves embedded assets from a read-only virtual folder (`/$bunfs/root`, `B:\~BUN\root` on Windows). `readdir`,
`stat` and `Bun.file` work there, but `realpathSync` does not: the first run of an executable of `examples/site`
stopped in `staticFiles` with `ENOENT: lstat 'B:\'`. The static file handler, prerendered pages (0165) and file
caching (0253) also rely on real modification times and on `lstat` for precompressed variants.

## Decision

`serveBuilt` checks `Bun.isStandaloneExecutable`. In an executable it calls `extractEmbedded`
(`src/cli/embedded.ts`), which reads the embedded `whippet-embed.json` (`{ id, builtAt, files }`, written by the
compile step) and copies every listed file to `<os temp>/whippet-<id>/`, setting each file's modification time to
`builtAt` so `Last-Modified` is the same on every instance of one build. The app is then built from that folder
exactly as `whippet start` builds it from `dist/`. Outside an executable nothing changes.

- A folder completed by an earlier start (a `.whippet-complete` marker, written last) is reused.
- Concurrent starts copy into folders of their own and rename into place; the first wins, the others use it.
- The temp folder follows `TMPDIR` (`TEMP` or `TMP` on Windows), so a container with a read-only root file system
  needs a writable temp folder.

## Alternatives

- **Serve from the virtual folder** and make every file system call tolerate it: touches the router, the static
  file handler, prerendered pages and caching, for a mode only the executable has. Copying keeps one code path.
- **Extract next to the executable**: its folder may not be writable, and a second copy of the executable in the
  same folder would share it.

## Gaps

- Folders of earlier builds stay in the temp folder until the system cleans it; each is the size of `dist/`
  without `server.js`.
- Startup copies the whole build once per new build id.
