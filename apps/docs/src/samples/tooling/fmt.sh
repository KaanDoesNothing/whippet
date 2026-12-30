# Rewrite every .whip file in place
bunx whippet fmt

# Only report files that are not formatted, and exit with 1 if there are any (for CI)
bunx whippet fmt --check

# Some files or folders only
bunx whippet fmt views
