Attempt 1 (as-run.sh, pin 5401c655, head 293818ec, SKIP_JUDGE=1): exit 1. Not the run of record.
- admin PUT ruled: run 1 and run 2 reports differ (cmp exit 1), only in update-rate-refused-forms. That scenario
  PUT one type five times; the judge masks only the clock value a row ends the scenario with, so the four earlier
  200 bodies on the MongoDB arm carried raw wall-clock updatedAt values. Scenario fixed at pin 1825b081 (one type
  per refused form, each PUT once). The pin file was edited while this run was still going, so this run's manager
  PUT ruled pass already read the fixed file (its cmp exit 0 is the first evidence for the fix, not a record).
- manager bulk preserved run 2: CANNOT ANSWER (exit 2), "TypeError: fetch failed" in scenario 13 of 34 after 12
  PASSes; the same scenario passed in run 1. Neither arm's log has an error or a crash trace. Counted as the one
  environmental failure the heavy-job rule allows to be re-run.
Every other route: preserved PASS twice, cmp 0, money checksum equal; ruled FAIL twice, cmp 0, checksums the same.
