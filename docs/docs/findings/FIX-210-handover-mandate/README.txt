FIX #210 - a Unit handover left the Management Mandate on the seller. Owner's ruling of 17 December 2026: ported as it was
in #219, fixed in its own PR (#230).

THE FIX: areas/core/ownership.service.ts transferOwnership publishes a sole buyer's new Ownership to the Ownership observers,
inside the handover's transaction, as openOwnership does. areas/pm/mandate/mandate-handover.ts (MANAGEMENT_MANDATE) takes the
place of NO_MANDATE_YET; it writes nothing and reads the result back for the answer and the audit row. Joint buyers are
unchanged (#228). The handover is serialised with other ownership writes.

WHAT THE OBSERVERS DO: one is registered, pm.management-mandate (areas/pm/mandate/mandate.service.ts). It closes the Mandate of
an ended Ownership and freezes its fee terms, opens one for the active Ownership, and moves the live fee row to it with its
terms unchanged. It writes pm_management_mandates and unit_fee_settings.mandate_id, and nothing else.

NO MONEY MOVES (unit-handover.postgres.test.ts, "moves no money"): across the handover the checksum of every money table is the
same, and seven tables change: audit_log, core_unit_events, ownership, pm_management_mandates, pm_rental_units,
sales_inventory_items, unit_fee_settings. Rent collected before it credits the seller and after it the buyer, with the same
Service Fee, and each month's Owner Invoice goes to the Owner of that month's first day.

FILES
  golden-master/                  main against this PR on both engines; every changed row explained.
  check-handover-mandates.md      the read-only check for the new system's PostgreSQL database after the import; the SQL beside it.
  check-control-seed.sql          its control: one healthy Unit, one damaged, one with joint owners. Scratch databases only.
  check-run.txt                   the check on an empty database (says NOTHING CHECKED), then on the seeded one (lists the damaged
                                  Unit and, apart, the joint one; not the healthy one).
  NO-LIVE-PATCH.md                why sukaan-api needs no patch.
  plants/plants.json              the fix taken out, and joint buyers notified: the verdicts, from vitest's JSON reports.

THE DEFECT MOVED NO MONEY EITHER (measured): with the fix taken out, every money assertion of that test still passes - checksums,
the buyer credited, the Service Fee, the buyer's Owner Invoice - and only the list of changed tables is red. The record was wrong,
not the money. Measured on one Unit with one PERCENTAGE fee and one FIXED fee.
