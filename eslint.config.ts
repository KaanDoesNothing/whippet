// ESLint 10 flat config. Bun loads this TypeScript file natively, which is why `bun run lint` runs ESLint
// under Bun (`bun --bun eslint`) instead of adding `jiti` for Node.
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";

export default defineConfig([
  // Docs snippets are shown, not run: they import .whip files and unpublished entry points.
  globalIgnores(["**/node_modules/", "**/dist/", "**/coverage/", "apps/docs/src/samples/"]),
  {
    files: ["**/*.ts"],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Numbers and booleans in template literals read clearly; objects and nullish values stay errors.
      "@typescript-eslint/restrict-template-expressions": ["error", { allowNumber: true, allowBoolean: true }],
    },
  },
  {
    // Tests assert on shapes the type system already proves; non-null assertions keep them short.
    files: ["**/*.test.ts", "**/test/**/*.ts"],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },
  // Last, so formatting rules never fight Prettier.
  prettier,
]);
