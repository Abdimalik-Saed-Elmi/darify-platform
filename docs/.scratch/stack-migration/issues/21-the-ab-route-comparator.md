# 21 — The A/B route comparator, run Mongo against Postgres

**What to build:** One tool that puts the same request to two implementations and reports the differences by name and content. Built once and used twice: here it compares Mongo against Postgres; later it compares a ported route against a recording. This is the proof, and it is most of the work. Today the behavioural oracle covers about 20 routes of 428. See ADR-057.

**Blocked by:** 17 - Translate the schema to PostgreSQL.

**Status:** ready-for-agent

- [ ] The comparator enumerates the route table rather than a chosen sample, and says how many of the 428 registrations it reached
- [ ] A difference is reported by name and content, never as a count
- [ ] It can record one side's answers to disk and compare against the recording later
- [ ] It judges from its own reporter and its exit code, and the two are proven to agree
- [ ] It is clean across the route table against PostgreSQL, with every remaining difference declared by name and content
