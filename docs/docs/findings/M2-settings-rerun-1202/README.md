# Ticket 60: the m2-settings lane re-run on the merged tree, 2 December 2026, and its hold removed

**Verdict: exit 0.** Merged tree `origin/main` `8f8a8b50`. Every step passed. Comparator run 1 and run 2 each give PASS and exit 0. `stable` shows run 2 reached run 1's judgement, `volatile` passes, and the reads wrote nothing. Result: **15 of 15 routes, 19 requests, 15 identical (0 differences after the declared masks), 0 declared, 0 unreached, 0 status disagreements, 0 5xx** (`route-tally.txt`, `route-summary.txt`).

## The declarations

Main's `expected-differences-settings.json` holds **0 classes**. Ticket 57 (PR #39) deleted the enum-order class on `PlatformEmailTemplateType`. So nothing was retired here, and nothing was added. This run is the measured clean re-run that the #39 protocol asks for.

## The hold removed (same PR, per the #39 protocol)

`scripts/held-routes.json`: the entry for **`/api/v1/global/settings/email-templates`** (ticket 57, enum order on PlatformEmailTemplateType) is deleted. The route answers identically in both PASS reports of this run: 4 requests, 200/200 and 400/400, 0 differences, and no declared class. The hold has nothing left to hold.

## First contact: a measurement flake in the volatility probe, not the port

`first-contact/` FAILed at the `volatile` step, before any comparator run. The probe takes 3 reads per side of `global/settings/health` and requires the pointers that vary between reads to equal the declared masks exactly. On the PostgreSQL side `/data/memory/heapTotal` happened not to change across the three reads (V8 had not grown the heap), so the measured set was 6, not 7 (`first-contact/volatility-measure.txt`). The process heap size is not database behaviour. The re-run from nothing used the probe's own documented knob, `M2_VOLATILE_SPACER=120` (default 40: requests sent between consecutive reads). All 7 pointers then varied on both sides, and the probe passed (`volatility-measure.txt`). No mask or rule was changed.

## Resources

mongod 27447 (replica set `rrwset`). dbpaths `C:/dev/m2-rrw-set-a1-mongo` and `C:/dev/m2-rrw-set-a2-mongo`. PostgreSQL `rrw_set_a1_pg` / `rrw_set_a2_pg`. Harness 4847/4848. The as-run scripts are in `as-run/`, with only the resource lines renamed. The PASS run was invoked as `M2_VOLATILE_SPACER=120 bash as-run/asrun-set-a2.sh <out>`.
