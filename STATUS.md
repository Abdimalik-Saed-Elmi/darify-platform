# Status

One page, at most 60 lines. Replace old text; do not add history. Tickets: GitHub issues #292 to #304.

## Goal

1. Go live on a new server with PostgreSQL. NestJS is the front door; routes not moved yet run on Express behind it.
2. Then move the rest to NestJS, one module at a time, until Express and MongoDB are gone.

## Done

- Monorepo, Next.js 16 website, PostgreSQL schema, install scripts in `deploy/`.
- On NestJS: 102 of 453 read routes and 204 save routes. On Express: 686, in `apps/api/scripts/m2/route-inventory.json`.
- Save routes needed for go-live have PostgreSQL tests in `apps/api/src/areas/pm/save-routes/`.
- The restore test cleans up without a permission error (#293), sign-in follow-ups (#295), rent follow-ups (#294, #306).

## Next

- #298 install on the test server, then #299 restore a real backup and #300 check every page as each role with
  `apps/web/harness/page-check.mjs` (written, not yet run on the real app).
- #301 fix broken pages by shared cause, #302 one full test day.
- #303 opening balances as at 31 January 2027, #304 open to staff.

## Blocked

- #298 waits for the owner: domain, server, e-mail service and backup storage (#296).

## Closed at go-live

Associations, sales and tenant online payment. #228 (joint buyers) and #225 (handover rules) wait until after go-live.

## Known, not yet done

- On the test server (#298), read the API's log after a sign-in: "was not believed" means the web app does not reach the
  API from the server's own address, and everybody then shares the limit of 50 refused sign-ins in 15 minutes.
- Pictures for PDFs come only from DigitalOcean storage; another provider's host must be added in `proxy-image/route.ts`.
- Most money columns are still `Float`. Integer cents come after Express and MongoDB are gone (ADR-056).
