# `docs/owner/` — the live protocol is NOT here until P8

**The owner protocol — `FROM-OWNER.md`, `TO-OWNER.md`, `QUEUE.md` — is read and written in
`sukaan-docs`, at `docs/owner/`, until P8. The copies in this directory are a SNAPSHOT and must
not be read as current.**

## Why, in the owner's words (25 November 2026, 12:15, section 3)

> Everything in `docs/` moves to the monorepo now and the monorepo is its only home — ADR-052 as
> written. `sukaan-docs/docs/` keeps a one-line pointer and nothing else.
>
> **The exception is `docs/owner/`.** FROM-OWNER, TO-OWNER and QUEUE **stay where they are until
> P8**, because that is the path the bridge reaches and where I write from. **A protocol moved
> mid-migration is a protocol that goes quiet on the day it is needed.**
>
> **The monorepo's `docs/owner/` carries a pointer saying the live protocol is still in
> `sukaan-docs` until P8**, so nobody reads a stale copy as current.

## What that means in practice

| file | where it is live | the copy here |
|---|---|---|
| `FROM-OWNER.md` | `sukaan-docs/docs/owner/FROM-OWNER.md` | a snapshot, already behind |
| `TO-OWNER.md` | `sukaan-docs/docs/owner/TO-OWNER.md` | a snapshot, already behind |
| `QUEUE.md` | `sukaan-docs/docs/owner/QUEUE.md` | a snapshot, already behind |
| `_add-*.md`, `_q-*.md` | `sukaan-docs/docs/owner/` | the four sections of 25 November (`_add-0510`, `_add-1330`, `_add-1415`, `_add-1820`, `_add-1215`, `_add-1225`) are NOT here |

**Measured at the reconciliation (25 November 2026):** `sukaan-docs` at `f9e597c` against this
subtree, all three of `FROM-OWNER.md`, `TO-OWNER.md` and `QUEUE.md` differ, and four
`owner/_add-*.md` sections exist only in `sukaan-docs`. They were deliberately NOT carried across,
because carrying them is what makes a snapshot look current.

**Everything else under `docs/` is the other way round: this monorepo is its only home (ADR-052),
and `sukaan-docs/docs/` is a pointer to here.**

At P8 the protocol moves here and this file is deleted in the same change.
