# 23 — The dependency rule in the architecture suite

**What to build:** The layering invariant becomes something the gate can see, which is the thing the folder names never were - an empty domain folder satisfies a census and proves nothing. See ADR-057.

**Blocked by:** 09 - Merge the three histories, because the rule lives in `apps/api`'s architecture suite at its new path. The old edge on 16 was deleted on 25 November 2026: this is source code plus a planted violation per rule, and a different gate having reddened **in CI** is not an input to writing it (`DEPENDENCIES.md`). **On the frontier, and a caution with it:** this is code in `apps/api`, where Lane 1 is carrying nine gates across - two agents editing that tree in parallel is the lane failure one level down.

- [ ] Nothing under a domain layer imports NestJS, Prisma, Express or anything HTTP
- [ ] A presentation layer never imports an infrastructure layer
- [ ] A Prisma delegate is reachable only from an infrastructure layer
- [ ] Each rule has a planted violation that reddens it, and the plant is asserted to have landed
- [ ] A module with fewer than four layers passes; an import pointing the wrong way does not
