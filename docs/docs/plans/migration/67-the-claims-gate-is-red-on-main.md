# 67 — check-route-claims-have-reports is red on main, and has been silently

**What to fix:** `node scripts/check-route-claims-have-reports.mjs` (ruling J) exits 1 on
`origin/main` itself: 33 claims, 11 backed, **19 offending docs — the same set on HEAD, on
main, and on the pre-wave baseline**, so the gate has been red without anyone noticing. It
is not wired into `.github`, which is how a red gate stays invisible — the exact failure
class RUN.md §6 names ("a gate that cannot answer says so and fails", but a gate nobody runs
answers to nobody).

**The offending pattern** (PR #45's review): older lane READMEs (M2-*-1126/-1201/-1202,
core-admin and core-manager retakes) whose "N routes compared" tables either cite no
directory-qualified `comparator-report*.json` path (the regex at
`check-route-claims-have-reports.mjs:90` requires a `dir/` prefix) or cite doc-relative
paths (`plant/…`, `retake/…`) the gate resolves from the repo root.

**Two-sided fix, measure first:** decide per offender whether the CLAIM or the GATE is
wrong — a README citing `plant/comparator-report.json` relative to itself is a sound claim
the gate misreads; a README citing nothing is an unbacked claim. Fix the gate to resolve
doc-relative paths (with a plant proving it still fails on a truly missing report), fix the
genuinely unbacked claims by naming their reports, and then **wire the gate into CI** so it
can never silently redden again.

**Blocked by:** None — can start immediately.

## Acceptance criteria

- [ ] Each of the 19 offenders dispositioned: gate-misread (path resolution fixed) or
      claim-unbacked (report named, or the claim corrected) — a table, committed
- [ ] The gate resolves doc-relative report paths; a plant (a claim citing a nonexistent
      report) still turns it red, both from the repo root and from a subdirectory
- [ ] `check-route-claims-have-reports.mjs` exits 0 on main, and a CI step runs it
- [ ] Reporter and exit code agree; the fix proven in CI's own environment, not only locally
