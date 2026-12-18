#222, P3 money slice M02 (plan phase-3/02-remaining-money.md section 3): invoices on NestJS.
cancel, DELETE and send-reminder, each on the admin and the manager mount: 6 write registrations; and the five GETs of
the same router on each mount (list, one invoice, KPIs, bulk preview, reminder context).
NOT MOVED: POST, PUT, bulk-generate and auto-generate (8 registrations): still on Express, ported in the next PR (M02b).

PIN   4a57dc75b3da45011ead37f7535316d87fda65c4  (p3/222-invoices-pin, Express)
HEAD  53bc3ff565ed943d2d623b26782d21ce0cd2b8e5  (p3/222-invoices, NestJS)

PROOF
(a) final/verdicts.json: every route PASS in both runs, and the two reports byte-identical (cmp 0).
(b) final/<route>/preserved/run<n>/money-checksum.json: nine tables equal on both engines after each run.
    final/cancel-admin/preserved/run1/checksum-seen-red.json: each table changed by a cent or a row, red, put back, equal.
(c) No route of this slice changes a rule, so there is no ruled scenario: no new entry in scripts/owner-ruled-differences.json,
    and writesRunOfRecord still names the last slice that has one.
(d) golden-master/: step 08-i1-invoice-edit (PUT then pay). pin-vs-head-mongo.txt is the diff of every output file of the
    MongoDB arm, pin against head (empty: identical). trees.txt: MongoDB against PostgreSQL, and head against main, from CI.
(e) apps/api/src/areas/pm/invoices/invoices.postgres.test.ts, in POSTGRES_SUITES: 7 cases, 3 of them races.
(f) plants/plants.json: nine plants, one per money rule, each red in the named case and restored by hash.

TWO DECLARATIONS THE COMPARATOR NEEDED (no product change)
DELETE only refuses, so its observed write set is empty. run.ts took that for "never observed"; it now accepts an empty set
when the inventory holds the observed refusal, and rule R5 then fails any change in any model (judge.test.ts).
The first e-mail attempt of a Company creates its three default EmailTemplate rows, on both engines alike: a conditional
model of send-reminder in core-writes/classes.json.
No send-reminder 2xx is in the comparator, because nothing may leave the arms: case 5 of (e) holds it with a fake provider.

FILES HERE
as-run.sh               the exact sequence of the run of record (pin against head), kept so the reports recompute.
gen-scenarios.mjs       writes the six scenario files (scenarios-*-financial-invoices-*.json).
prep-fixture.cjs        the lane fixture's float noise rounded to cents in the lane's source copy; adds no row.
invoices-checksum.ts    the money checksum over nine tables.
