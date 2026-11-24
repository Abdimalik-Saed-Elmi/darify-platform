# 08 — The monorepo skeleton

**What to build:** An empty monorepo that installs and runs its task graph: Turborepo 2, pnpm 9 workspaces, Node 22, the shared packages, Prettier and ESLint 9. No application code yet, so it can be built before the histories arrive.

**Blocked by:** None - can start immediately.

**Status:** ready-for-agent

- [ ] `pnpm install` succeeds from a clean clone on Node 22
- [ ] Workspaces cover `apps/*` and `packages/*`, with `packages/{tsconfig,eslint,config,types,ui}` present and buildable
- [ ] `turbo run build lint type-check test` resolves with no package failing
- [ ] No task that will become a gate is cached - see ticket 15 for the rule
