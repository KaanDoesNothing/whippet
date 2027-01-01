// ESLint 10 flat config. Bun loads this TypeScript file natively, which is why `bun run lint` runs ESLint
// under Bun (`bun --bun eslint`) instead of adding `jiti` for Node.
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import { defineConfig, globalIgnores } from "eslint/config";
import tseslint from "typescript-eslint";
import whippet from "eslint-plugin-whippet";

export default defineConfig([
  // Docs snippets are shown, not run: they import .whip files and unpublished entry points.
  globalIgnores([
    "**/node_modules/",
    "**/dist/",
    "**/coverage/",
    "**/.whippet/",
    "**/.vercel/",
    "apps/docs/src/samples/",
  ]),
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
  // The repository's own templates: the docs site and the examples.
  ...whippet.configs.recommended,
  { files: ["**/*.whip"], rules: js.configs.recommended.rules },
  {
    // Every @html in the docs pages and components writes HTML that the docs build produced itself (Shiki highlighting,
    // compiled samples, Bun.markdown), never user input, so one explanation here replaces a comment per use.
    files: ["apps/docs/app/**/*.whip"],
    rules: { "whippet/no-raw-html": "off" },
  },
  {
    // The UI kit's handlers move focus and read the DOM in the browser (decision 0521); these are the globals they use.
    // The shadcn/ui port's copies in examples/shadcn are the same code (decision 0650), and the tracker's handlers
    // (examples/tracker) use the same browser globals.
    files: [
      "packages/whippet/src/ui/**/*.whip",
      "examples/shadcn/app/components/ui/**/*.whip",
      "examples/tracker/app/**/*.whip",
    ],
    languageOptions: {
      globals: Object.fromEntries(
        [
          "CustomEvent",
          "Element",
          "HTMLAnchorElement",
          "HTMLButtonElement",
          "HTMLDetailsElement",
          "HTMLDialogElement",
          "HTMLElement",
          "HTMLImageElement",
          "HTMLInputElement",
          "Node",
          "document",
          "fetch",
          "getComputedStyle",
          "matchMedia",
          "setTimeout",
          "window",
        ].map((name) => [name, "readonly"]),
      ),
    },
  },
  // Last, so formatting rules never fight Prettier.
  prettier,
]);
