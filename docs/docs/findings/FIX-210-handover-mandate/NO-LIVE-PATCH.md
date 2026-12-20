# #210: no live patch applies

The defect is in the Unit handover (`POST /units/:unitId/handover`). That code is not in the live Express app's repository,
`sukaan-api`, so there is nothing to patch there and nothing to run on the production database.

Evidence, read on 17 December 2026 from `sukaan-api` `main` at `9eda8f03`:

- no file under `src` or `prisma` contains "handover" (0 files);
- no file there contains "mandate" (0 files), and the schema has no Mandate, Deal, Sales, Person or Unit Event model;
- `src/areas/pm` does not exist (GitHub answers 404).

The handover exists only on unmerged branches of that repository.

Not seen: which commit the live server runs. This note relies on "a merge to `sukaan-api` `main` is the deploy".
The check in `check-handover-mandates.md` is for the new system's PostgreSQL database, after the import.
