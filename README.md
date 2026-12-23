# Darify

**Multi-tenant property management platform.** One product, three business lines on one core:
Property Management, Association Management and Real Estate. Sold per module; a building is
counted once; core is never sold.

This repository is the monorepo the platform is being migrated into. The product is live and
its history is in three repositories being merged here — see `docs/plans/MIGRATION-BRIEF.md`.

## The stack

| Layer | Choice |
|---|---|
| Monorepo | Turborepo 2, pnpm 9 workspaces, Node 22 |
| API | NestJS 11 · presentation / application / domain / infrastructure per module · zod input checks · Swagger at `/docs`, built from those zod schemas (off in production unless `API_DOCS=on`) |
| Database | PostgreSQL 16 · Prisma · one database, one schema |
| Money | Most money columns are still `Float`; they become `Decimal(18,2)` after the move (ADR-060). Associations and sales use integer minor units (ADR-010) |
| Web | Next.js 16 App Router · React 19 · Tailwind 4 · Radix · TanStack Query · Zod |
| Shared | `packages/{tsconfig,eslint,config,types,ui}` |
| Tests | Vitest everywhere · Playwright for end-to-end |
| CI | GitHub Actions against a real PostgreSQL, running the real migrations |
| Documents | `@react-pdf/renderer` |

## Layout

    apps/
      api/        NestJS. `src/platform/` and `src/business/<area>/`; presentation / application / domain / infrastructure per module
      web/        Next.js. Server Components by default
    packages/
      types/      shared types — defined once, never redefined in an app
      ui/         shared components
      config/     shared runtime configuration
      tsconfig/   eslint/
    docs/
      owner/      the owner protocol: FROM-OWNER, TO-OWNER, QUEUE
      plans/      the migration brief, the plan, the ticket list
      decisions/  ADRs — numbered, cited from the code

## Tenancy

**One database.** Every model either carries `company_id` or is on the named global list; there
is no third state. A repository method cannot be called without its scope. Database-per-tenant
was considered and rejected — `docs/plans/STACK-MIGRATION.md` §4.10 has the measured reasons.

## Installing on a server

`deploy/README.md`: a new server from empty to signed in, updates, going back, backups.

## How work is done here

- **Nothing lands on its own author's verdict.** Money changes go one at a time, each reviewed
  by somebody who did not write it.
- **Every gate ships with a planted failure, on the side of the claim it makes.**
- **A completeness claim is a measurement** — to claim "all N sites", plant an N+1th and prove
  the sweep finds it.
- **A number in a report is copied from an artifact, and a measurement names the ref it was
  taken at.**
- **A gate that cannot answer says so and fails.** It never exits 2 to be read by hand, and it
  never answers differently on two machines with the same code.
- **A verbatim record is evidence, not data.** Audit images and gateway responses are never
  rewritten by a conversion.

`docs/owner/QUEUE.md` is the live queue and the only place status lives.
