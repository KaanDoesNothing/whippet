// eslint.config.ts
import whippet from "eslint-plugin-whippet";

export default [
  ...whippet.configs.recommended,
  {
    files: ["**/*.whip"],
    rules: {
      "whippet/prefer-class-shorthand": "error",
      "whippet/button-has-type": "warn",
    },
  },
];
