The Express-vs-Express dry run (RUNS=1, <head> = <pin> = 023010fa), as as-run.sh ran it on 8 Dec 2026.
admin-buildings run 1 finished: PASS exit=0 over 56 scenarios, the Unit and RentalProfile money checksum equal
on both arms (54 rows each). Both arms served the Express route; the PostgreSQL arm answered every 201 and the
refuse-plan-limit 403, so the legacy PG path's 500 (CompanyOverrideKind) is gone at the pin (b8c4f820).
The run was then STOPPED by the machine (memory critically low) during manager-buildings; its processes were
stopped by their recorded PIDs and its databases dropped. The override probe was not reached in a useful form
(the pin tree has no probe script by design: it exists only at <head>).
