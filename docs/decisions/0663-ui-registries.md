# 0663: Registries in shadcn/ui's format, and remote ones over HTTPS

**Status:** accepted, 2026-12-31. Part of [0662](0662-whippet-ui-command.md).

- **Format:** shadcn/ui's `registry.json` (items with files by path) and `registry-item.json` (files with
  `content`), so a Whippet registry is hosted the way shadcn/ui's are. Targets use the `@ui/` placeholder. The
  built-in registry is the port's folder (0650); its index lists files by path and the command reads them from disk.
- **Remote:** `--registry <url>` (or `registry` in `whippet-ui.json`) reads `<url>/<name>.json`, or a URL template
  with `{name}`. Only `https:` (plain `http://localhost` in tests only), redirects refused, a 10 s timeout, 1 MB
  per document (checked while reading, not only from `content-length`), 256 kB per file, 50 files per item, 100
  items per run.
- **Paths:** a target must be relative, `/`-separated, without `.` or `..` parts, inside the components folder, and
  end in `.whip`, `.ts`, `.css`, `.md` or `.json`. Two items writing one path differently is an error.
- **Consent:** files from a remote registry are printed, and written only with `--yes`. Dependencies on other
  registries' URLs are refused; npm packages are printed.
- **Not applied:** `cssVars`, `css`, `envVars` and `tailwind` fields. Writing into the app's stylesheet and `.env`
  from a remote document is a larger trust step; a later record may allow it with the same consent.
