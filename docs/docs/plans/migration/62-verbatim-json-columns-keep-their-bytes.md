# 62 — Verbatim Json columns keep their bytes: jsonb reorders keys

**What to build:** PostgreSQL's `jsonb` normalises objects — key order is lost — so a stored
gateway payload reads back with **equal values and different bytes** than MongoDB stored.
Lane 50 measured it live: `SmsMessage.providerResponse` comes back
`{Data, ResponseCode, ResponseMessage}` where MongoDB holds
`{ResponseCode, ResponseMessage, Data}` (`M2-messaging-webhooks-1202/verbatim-records-full.txt`).
The standing rule already decides this — **a verbatim record is evidence, never rewritten by
a conversion** — so every evidence-bearing Json column moves to a byte-preserving type
(`@db.Json`, which stores the text as given), and a gate keeps it so.

**Scope is a measurement, not a list from memory:** the MongoDB schema has 26 Json fields.
Classify every one: *verbatim evidence* (stored external payloads, audit images — known
members: `SmsMessage.providerResponse` and payloads, both `WaafiPayTransaction.rawResponse`
fields, `AuditLog` old/new data and metadata, and the candidates PR #27's review listed:
`UnitEvent.summary`, `DealEvent.facts`, `ReservationEvent.facts`,
`DoubleSaleHold.record`/`matches`, `InvoiceReminder.channelResults`/`messages`,
`LevyRun.residualHistory`, `AssocReconciliation.checks`) versus *structural data* the
application composes itself (may stay `jsonb`). Each of the 26 gets a written verdict.

**Do it before cutover:** a type change is free while P3 databases rebuild from the baseline;
after real data lands it is a migration with a copy.

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [ ] All 26 Json fields carry a verdict (verbatim → `@db.Json`, structural → stays), the
      classification committed with the ref it was read at
- [ ] A byte-identity gate: store a deliberately key-ordered payload through the loader, read
      it back on PostgreSQL, compare BYTES — and a plant (one verbatim column flipped back to
      `jsonb`) turns the gate red before being reverted
- [ ] The baseline DDL regenerated; the affected lanes' loaders unchanged (the loader already
      writes what MongoDB holds — only the column type moves)
- [ ] Lane 50's table-level measurement re-run: `providerResponse` byte-identical both sides
- [ ] MongoDB untouched; `tsc` clean; harness boots

> **Amendment (2 Dec, from lane 52):** AuditLog routes RETURN the raw images, and jsonb reordered keys in 66 of 85 — wire-visible, comparator-blind (parsed-JSON comparison). Also: a field absent in MongoDB lands as JSON null, not SQL NULL, on PostgreSQL (oldData 50, newData 34, metadata 9 rows in the lane fixture) — the byte-identity gate must cover both.
