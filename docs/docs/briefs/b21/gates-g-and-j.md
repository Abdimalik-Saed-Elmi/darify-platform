# The last two gates on rulings G and J, and why nothing landed

Run on API `b4ede00` (`spike/b19-int`, the whole G and J batch) on 14 November 2026,
18:12 to 18:20, holding the run slot. Script: `.b15-int-scripts/b16-mongo-gm.sh b20g all`.

## Live MongoDB suites: 194 of 194 passed, 25 files

Unchanged from the last landing's count. The script reports exit 1, and the reason is not a
test: the run ends with one `[vitest-worker]: Timeout calling "onTaskUpdate"`, the test
runner's own reporter timing out, which the unit suite does on the landed commit too. The
`BOOKS_POSTING_FAILED` lines in the log are the alarm cases those suites assert.

## Golden master: 27 of 31 identical, 4 differ. The landing rule is 3.

**No figure moved. In the entire run, beyond the three declared files, exactly two lines
changed, and both are record ids:**

```
02-payment-allocation/waafipay.json
-             "invoiceId": "174228840000013",
+             "invoiceId": "174228840000026",
-             "invoiceId": "174228840000026",
+             "invoiceId": "174228840000061",
```

The amounts, the currencies, the descriptions and the gateway reference ids on those same
records are identical. The three files that were already declared to differ
(`books-health-check.json`, `trial-balance-2025-02-28.json`,
`trial-balance-2025-03-31.json`) carry the same hashes as the previous landing's compare
file (`gm/b19s.compare.txt`), and their difference is the same single `booksStartDate`
line — `2024-11-30T21:00:00.000Z` against `2024-12-01T00:00:00.000Z`, the same instant
read in Mogadishu time or in UTC.

**What moved the ids.** The gateway's fake invoice ids are a timestamp plus a counter, and
the counter now stands further along by the time those two records are made: 13 → 26 and
26 → 61. The batch's guards write one `unitLettingGuard` document inside the invoice and
payment transactions they protect, so records are allocated earlier in the run than before.
The same golden master on the previous commit matched the baseline, and the batch is the
only difference, so the cause is the batch; the mechanism above is inferred from what the
guards write, not separately proven.

## So nothing landed, and this is the owner's call

The landing rule is "28 of 31 identical, 3 differ, matching the previous landing's compare
file". This run does not meet it, and re-baselining is not ours to decide
(`docs/decisions/ADR-049-no-production-re-baseline.md`).

- **Recommended: accept the fourth file as declared and land.** No money, no date and no
  reference moved; two opaque gateway counters did. The guards are the reason, they were
  ruled and reviewed, and the shift is a consequence of writing one extra document inside
  a transaction — which is already recorded for him as something to measure against a real
  database before go-live.
- Or **hold G and J until the ids are made stable** — the gateway's fake counter could be
  seeded per step rather than per record. That is test-harness work, not product work, and
  it is not measured.
- If left: four reviewed money guards stay unlanded, on `spike/b19-int` at `b4ede00`, with
  every other gate green.

Everything else on the batch: tsc clean; unit suite 2378 passed, 0 failed; business-day
zones 81 of 81; two independent ledger reviews, both ending LAND.
