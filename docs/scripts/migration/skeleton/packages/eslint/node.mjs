import base from "./base.mjs";

/** apps/api. Node, no DOM. */
export default [
  ...base,
  {
    files: ["**/*.ts"],
    rules: {
      // domain/ must not reach for the framework. The architecture test is the gate; this is the
      // editor-time nudge that costs nothing (P4's dependency rule, ticket 23).
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@nestjs/*", "express", "@prisma/client"],
              message:
                "nothing under domain/ may import NestJS, Express or Prisma - see the dependency rule (ticket 23)",
            },
          ],
        },
      ],
    },
  },
  {
    // Only domain/ carries that restriction; the other three layers exist to use the framework.
    files: [
      "**/application/**/*.ts",
      "**/infrastructure/**/*.ts",
      "**/presentation/**/*.ts",
      "**/*.spec.ts",
      "**/*.test.ts",
    ],
    rules: { "no-restricted-imports": "off" },
  },
];
