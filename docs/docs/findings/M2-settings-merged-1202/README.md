# m2-settings (15 read routes) re-run on the merged tree (ticket 55 + ticket 53), 2 December 2026

**Verdict: exit 0.** Comparator runs 1 and 2 each give PASS and exit 0, the two runs reach the same judgement, and the reads wrote nothing (`retake-verdict.log`). 19 requests: 0 status disagreements, 0 5xx.

- **Ticket 53's acceptance criterion:** `utility/settings`, `/email`, `/sms`, `/whatsapp`, `/pdf` and `/pdf/context` were 403/500 and are now **403/403**.
- **Declarations:** `before-declarations-old/` is the run against the old declarations. It FAILs with 0 undeclared differences and **exactly 12 stale classes**, all utility/settings (cause: "Unknown field utilityCompanyIds"). They are deleted together with their one rule. One class remains: email-templates enum order.
- **Attempt 1** (`before-declarations-old/retake-verdict-attempt1-relative-outdir.log`) exited 2. `retake-settings.sh` does not make its output directory absolute, so the harness could not find it. It was resumed from `serve` with an absolute path.
