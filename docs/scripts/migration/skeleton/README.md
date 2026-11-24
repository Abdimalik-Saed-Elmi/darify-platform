# Sukaan

One repository, three histories. `apps/api` is `sukaan-api`, `apps/web` is `sukaan-web`, and
`docs/` is `sukaan-docs` — all three rewritten into their subdirectory and merged, so every commit
is still reachable and `git log --follow` works through the move (ADR-052).

```
apps/api            the Express + Prisma API         (from origin/phase-0/boundaries)
apps/web            the Next.js app                  (from origin/spike/b21-ui)
docs/               the ADRs, plans and owner protocol, and two of the gates
packages/tsconfig   the shared TypeScript bases
packages/eslint     the shared ESLint 9 flat configs
packages/config     environment reading that refuses rather than defaults
packages/types      the money and Company-scope vocabulary
packages/ui         cn, the three colour layers, and the shared components
```

## Getting started

Node 22 and pnpm 9 (`corepack` reads `packageManager` in `package.json`).

```bash
pnpm install --frozen-lockfile
pnpm run build
pnpm run gate          # lint, type-check and test, all forced
```

## The rules this repository is built on

- **A verdict is never read through a pipe.** The exit code belongs to the last command.
- **A cache must never decide a verdict.** `lint`, `type-check`, `test` and every `gate:*` task
  carry `cache: false`, CI runs them with `--force`, and `scripts/check-no-cached-gates.mjs` is the
  gate over that rule with `scripts/prove-no-cached-gates.mjs` planting a cached task to prove it.
- **A gate that cannot answer must say so and fail.** Exit 2 is "could not run", and it is never 0.
- **A completeness claim is a measurement.** To claim "all N", plant an N+1th and prove the sweep
  finds it — and plant on the side the claim is about.
- **A suite that skips is not a suite that passed.** No `--passWithNoTests`, in any runner.
- **Money is integer minor units** (ADR-010), percentages are integer basis points, and a rate is
  an integer in a named sub-minor scale. `packages/types` is that vocabulary.
