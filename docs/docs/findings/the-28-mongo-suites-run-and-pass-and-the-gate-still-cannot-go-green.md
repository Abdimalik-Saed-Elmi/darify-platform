# The 28 mongo suites run, and pass — and the gate still cannot go green

**26 November 2026.** Every run of this project's whole-suite gate, all day, carried
`wholeSuiteTested: false` and the line *"28 mongo suite(s) RAN NOTHING and this run did not declare
`--no-mongo`"*. Four lanes, a money landing and a coverage number were all reported against a suite
that never executed those files. **This is what happens when you execute them.**

## Setting up the switches is the whole trick

They are **four** variables, not one, and the URL shapes differ — which is why they had never all
been set at once:

| variable | suites | shape |
|---|---|---|
| `TIER2_INDEX_TEST_URL` | 27 | `mongodb://127.0.0.1:PORT/?replicaSet=rs0&directConnection=true` |
| `ASSOC_MONGO_TEST_URL` | 3 | the same **with a database name matching `[a-z0-9_]+_test`** |
| `TITLE_TEST_URL` | 1 | bare, as TIER2 |
| `RESERVATION_LINK_TEST_DB` | 1 | optional; defaults |

One mongod with `--replSet rs0` on a single port serves all four. **The assoc suites' old collision
is already fixed** — each overrides the URL's database with its own `DB` constant, a change made on
23 Nov after two of them in one shard wiped each other's rows mid-test and the failures read like
product bugs.

## The result: they pass

| | mongo skipped | **mongo run** |
|---|---|---|
| `RAN NOTHING` complaints | **28** | **0** |
| tests skipped, per shard | 0 / 32 / 36 / 61 / 71 | **0 / 0 / 0 / 0 / 0** |
| failing assertions | 1 | **1** |
| which | `ownership-single-writer` | `ownership-single-writer` (same, pre-existing) |

**Not one of the 28 suites failed.** `unit-handover.mongo.test.ts` (32 tests), `repost-guard`,
`double-sale`, the three assoc suites, `levy-run`, `reservation.service`, `bulk-invoice-m14`,
`partial-unique-indexes` — all of them, against a real replica set, first time ever.

## And the gate still cannot go green, for a reason no test reports

**Shards `rest 3/4` and `rest 4/4` exit 1 while their own JSON reporters say `success: true` and
`0 failed`.** The runner catches the disagreement and prints exactly `rest 3/4: exit 1` with nothing
more to say, because there is nothing in the report to name.

**It is not any one file.** Run alone, with the same switches and the same mongod:

    unit-handover.mongo.test.ts    exit=0   32 passed, 0 failed
    repost-guard.mongo.test.ts     exit=0    4 passed, 0 failed

So it appears only when 79 files share a shard — a process-level exit after the assertions are
done, the shape of an unhandled rejection or a handle left open by a live-mongod connection during
teardown. **Unlocalised. Not chased further today.**

## What this means for CI, and it is not the happy answer

**Do not turn these switches on in CI yet.** It would take the gate from "red for one named
assertion" to "red for one named assertion plus two shards that exit 1 with nothing to show for
it" — and *a gate that cannot say why it failed is the family this project has spent two weeks
closing.* The value of turning them on is real: 28 suites of real-database behaviour, including the
transaction and write-conflict tests behind the money retry work. **It is worth doing after the
exit-1 is explained, not before.**

**And one thing to stop repeating:** `wholeSuiteTested` is computed as `pass && !NO_MONGO`, so it is
false whenever anything at all fails. It has never once been true. Reading it as "the mongo suites
were skipped" is wrong — the runner's separate `RAN NOTHING` line is what says that, and **that line
is now at zero.**
