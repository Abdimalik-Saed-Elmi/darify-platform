# core-manager — the gate reading this lane's driver does not take itself

`retake-core-manager.sh` on `main` is outside both of the fixture gate's wiring points (cause
**F17**, ticket **89**): it exports `M2_SOURCE_MONGO_URL` / `M2_SOURCE_MONGO_DB` and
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
take; the gate is a thing the driver cannot skip. Ticket 89 restores it and proves it both ways.
