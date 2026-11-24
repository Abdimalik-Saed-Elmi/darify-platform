// ESLint 9 flat config at the monorepo root. Each app keeps its own config; this one covers the
// root-level scripts and is the fallback for anything not inside a workspace package.
import base from "@sukaan/eslint-config/base.mjs";

export default [
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/.next/**",
      "**/.turbo/**",
      "**/coverage/**",
      // The docs repository's content, which travels in unchanged.
      "docs/**",
    ],
  },
  ...base,
];
