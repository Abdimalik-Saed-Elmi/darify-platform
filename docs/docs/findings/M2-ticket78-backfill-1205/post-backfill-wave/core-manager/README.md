# core-manager — the gate reading this lane's driver does not take itself

`retake-core-manager.sh` on `70272a4f` (this branch's base) is outside both of the fixture gate's wiring points (cause
**F17**): it exports `M2_SOURCE_MONGO_URL` / `M2_SOURCE_MONGO_DB` and
`migrate-core-manager.mjs` reads them directly, so no lane copy is made and nothing refuses a
ragged source.

So the reading was taken by hand, against the source that driver actually reads, before the lane
ran:

```
node apps/api/scripts/m2/gate-fixture-normalised.mjs mongodb://127.0.0.1:27017 sukaan_b23_test
  -> exit 0, FIXTURE NORMALISED, measuredSites 487, fullyPresent 487,
     raggedSites 0, raggedDocuments 0, absentFromEveryDocumentSites 0
```

`04b-fixture-gate-BY-HAND.json` is that report, and the exit code is the verdict.

**This is not the gate and it is not offered as one.** It is one reading a human remembered to
take; the gate is a thing the driver cannot skip.

**Resolved on `main` by PR #69** (`17829ba6`): there line 117 of `retake-core-manager.sh` calls
`gate-fixture-normalised.mjs` against the source the driver is about to read. This wave's branch is
cut from `70272a4f`, before PR #69, so this lane still runs the ungated driver and this reading is
what stands for the gate here. No ticket number is claimed for F17 (see its row in
`docs/docs/findings/BROKEN-81-CAUSES.md`).
