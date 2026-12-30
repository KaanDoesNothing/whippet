# Check every .whip file in the project, with the project's tsconfig.json
bunx whippet check

# Check some files or folders only
bunx whippet check views/Login.whip views/components

# Only write the .d.whip.ts declarations, for example before running tsc
bunx whippet types
