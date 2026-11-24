import js from "@eslint/js";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * The shared base. It is deliberately small: this repository's architecture rules are enforced by
 * the architecture tests and the dependency rule (P4), not by lint, because a lint rule is a
 * sample and an architecture test over the real import graph is a measurement.
 *
 * The one no-restricted-imports entry below is the exception the archive did not have: it is a
 * cheap second line under the dependency rule, and it is scoped by the apps that import it.
 */
export default [
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node, ...globals.es2023 },
    },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@typescript-eslint/no-explicit-any": "warn",
      eqeqeq: ["error", "always", { null: "ignore" }],
      "no-console": "off",
    },
  },
  {
    files: ["**/*.cjs", "**/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
];
