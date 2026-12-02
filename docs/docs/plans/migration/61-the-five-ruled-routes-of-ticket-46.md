# 61 — The five ruled routes of ticket 46 enter coverage under ruling #25(a)

**What to build:** Ticket 46 closed with five routes unreached because **live MongoDB answers
500 on them** (Prisma's Mongo connector rejects OR-combining `some`+`none`;
`docs/docs/findings/M2-tenancy-people-1201/mongo-500-evidence/`): manager `GET /users`,
`/users/:userId`, `/tenants`, `/tenants/:tenantId`, `/tenants/:tenantId/leases`. The owner
ruled (a) on issue #25: **PostgreSQL keeps working; the 500-vs-200 is a declared, reviewed
difference.** This ticket lands that:

1. Mount the five manager routes in the tenancy lane (they are already in
   `lane-m2-tenancy-people.ts`'s plan as parked; unpark them).
2. Declare the status difference per route in the lane's expected-differences with the reason
   naming issue #25 and `needsReviewer: true`.
3. The five routes are already registered in `scripts/owner-ruled-differences.json`; the
   coverage gate counts an owner-ruled route once a committed PASS report compares it
   (proven both ways at `cf5add64`). Verify the count moves 0→5 on your branch.
4. Re-run the tenancy lane (its resources: mongod 27341/m2ten, dbpath C:/dev/m2-ten-mongo —
   a leftover of the merged lane; set it aside by rename, never delete), two PASS runs,
   reports to a fresh `M2-tenancy-people-ruled-<MMDD>/`.

**The declared differences go to a fresh-context reviewer** — a ruling authorises the class;
the reviewer still signs the members (the #25 treatment, stated on the issue).

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [ ] Five routes compared; their status differences declared, bounded (member counts +
      membersSha), each reason naming issue #25
- [ ] The Postgres side answers 200 with sane bodies — committed in the report; the Mongo
      side's 500s match the committed probe's per-principal predictions
- [ ] `node scripts/coverage-across-refs.mjs` on the branch: "owner-ruled differences
      counted: 5 of 5" and COVERED up by exactly 5, quoted with the ref
- [ ] Reviewer signs the declared classes in a fresh context before the PR lands
