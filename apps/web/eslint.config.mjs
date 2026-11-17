/**
 * ESLint could not run in this repository at all. It threw before reading a single file:
 *
 *   TypeError: Converting circular structure to JSON
 *       at JSON.stringify (<anonymous>)
 *       at ConfigValidator.formatErrors (@eslint/eslintrc/lib/shared/config-validator.js:308:45)
 *
 * The cause: this config passed `eslint-config-next` through `FlatCompat`, the shim that converts an
 * OLD eslintrc-style config into a flat one. `eslint-config-next` 16 does not need converting - its
 * `core-web-vitals` and `typescript` entry points already EXPORT FLAT CONFIG ARRAYS (4 and 5 objects
 * respectively, carrying `files`, `plugins`, `languageOptions`, `settings` and `rules`). Handing a
 * flat config to the eslintrc validator makes it walk a plugin object that refers back to itself, and
 * `JSON.stringify` on that throws before any lint rule is reached.
 *
 * So they are imported directly. No shim, no conversion, and `@eslint/eslintrc` is no longer needed
 * here (the dependency is left in package.json; removing it is a separate question).
 *
 * This changes NO gate verdict: the static gate runs `tsc --noEmit`, `next build` and the diff guard,
 * and has never run ESLint - it could not. What it restores is the tool, so the next person who types
 * `npm run lint` gets an answer instead of a stack trace.
 */
import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypeScript,
  {
    // Build output and vendored baselines are not ours to lint. `.next` in particular holds generated
    // files that are not valid TypeScript - the same ones that broke the type check until tsconfig
    // excluded them.
    ignores: [
      ".next/**",
      "out/**",
      "node_modules/**",
      "harness/baseline/**",
      "public/**",
      "next-env.d.ts",
    ],
  },
];

export default eslintConfig;
