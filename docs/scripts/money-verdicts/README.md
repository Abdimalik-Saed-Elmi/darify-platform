# money-verdicts

One verdict per money-bearing field in the Prisma schema, and a gate that keeps the list true.

Built for ticket 07 (`.scratch/stack-migration/issues/07-money-verdict-list-169-fields.md`), which
the migration brief's §2.1 requires before any money migration is written. The categories come from
ADR-056 (as amended); the deliverable is `docs/plans/MONEY-VERDICTS.md`, which is **generated** —
change `verdicts.json` and re-render, never edit the document.

## The four scripts

| | |
|---|---|
| `extract.py` | Reads `prisma/schema.prisma` at a named git ref and emits every `Float` and every `Json` field with the doc comments above it. Reads via `git show`, in UTF-8, so the output is the same on every machine. |
| `verdicts.json` | The judgement: one entry per field. The only hand-maintained file here. Its `$comment` holds the scale each verdict converts to. |
| `check.py` | The gate. Exit 0 complete and justified, 1 not, **2 could not run** — never 0. Writes its JSON report to stdout or `--report`; human lines go to stderr, so stdout stays parseable and no verdict has to be read out of prose. |
| `prove-check.py` | Plants faults and requires the gate to redden on each, asserting every plant landed first. Plants on **both** sides: a new model committed into a throwaway repo, and mutations of `verdicts.json`. |
| `render.py` | Generates `docs/plans/MONEY-VERDICTS.md`. Idempotent. |

## Running them

```
python -I scripts/money-verdicts/check.py       --repo Backend --ref origin/phase-0/boundaries
python -I scripts/money-verdicts/prove-check.py --repo Backend --ref origin/phase-0/boundaries
python -I scripts/money-verdicts/render.py      --repo Backend --ref origin/phase-0/boundaries \
        --out docs/plans/MONEY-VERDICTS.md
```

`Backend/` is the `sukaan-api` repository. **Always pass a ref, never read its working tree:** that
tree is checked out on `main`, which is the 6 November characterisation baseline and 441 commits
behind the system.

`-I` on every invocation, because the scripts invoke each other that way.

## Adding a field to the schema

The gate fails until the field has a verdict. That is the point. Add it to `verdicts.json`,
re-render, and run the prover.

## What this gate proves, and what it does not

It proves **coverage** (no field in the schema is missing a verdict, and no verdict names a field
that is not in the schema), **vocabulary**, and that a judgement a reader would question carries a
written reason.

**It cannot prove a verdict is right.** An independent review found two wrong verdicts and two
wrong scales while both gates were green — `docs/findings/TICKET-07-review.md` records all fifteen
findings and what each one changed. Three of the gate's rules exist because of that review, and the
money-word rule reads a field's name as well as its comment because reading only the comment
reached 29 of 169 fields.

## Open

**Python is new to this repository's gates** — these are its only `.py` files, against a precedent
of PowerShell and `.mjs`, and ADR-053's CI provisions no Python toolchain. At ticket 34 this gate
moves into `apps/api` beside the schema it guards; that move is either a rewrite in TypeScript or an
ADR adding Python to CI. Undecided, and recorded in the review document rather than settled here.
