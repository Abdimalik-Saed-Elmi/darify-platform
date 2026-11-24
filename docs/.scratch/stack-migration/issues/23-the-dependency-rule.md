# 23 — The dependency rule in the architecture suite

**What to build:** The layering invariant becomes something the gate can see, which is the thing the folder names never were - an empty domain folder satisfies a census and proves nothing. See ADR-057.

**Blocked by:** 16 - Every gate reddens in CI on a planted failure.

**Status:** ready-for-agent

- [ ] Nothing under a domain layer imports NestJS, Prisma, Express or anything HTTP
- [ ] A presentation layer never imports an infrastructure layer
- [ ] A Prisma delegate is reachable only from an infrastructure layer
- [ ] Each rule has a planted violation that reddens it, and the plant is asserted to have landed
- [ ] A module with fewer than four layers passes; an import pointing the wrong way does not
