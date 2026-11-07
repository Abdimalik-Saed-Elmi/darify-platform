# Brief 9, section GU (guards): report

**Section agent GU.** Branches `spike/b9-gu-guards` (from `spike/three-lines-integration` @ `9fad621`, worktree `C:\dev\sukaan-wt\b9-gu`) and `spike/b9-gu-kernel` (from `spike/b8-j-kernel-proof` @ `345758a`, worktree `C:\dev\sukaan-wt\b9-gu-kernel`). Ports 27173 and 27178.

## Unmapped files: the threshold, written before the count

**Written at 11:01 EAT, before any mapped run and before counting a single crossing.**

*Disclosed at the time:* I had read the contract review's file count (65 "not yet mapped" production files on `9fad621`, naming `src/prisma/**`, `src/services/jobs/**`, `src/services/ai/**`, `src/config/uniqueness-cutoff.ts` and the 27 files of `src/services/report/**`). I have not counted, grepped or estimated the crossings those files carry. I know the current code allowlist has 207 entries over about 390 mapped files.

**Which files are mapped and which are exempt (decided before counting):**
- **Exempt, as composition roots:** `src/index.ts` and `src/routes/**` (as today), plus `src/prisma/**` (seed, purge and backfill scripts, run by hand, that touch every area by purpose). Exempt files are covered by the hop rule instead: no checked file may import one.
- **Mapped:** everything else under `src/**` that is unmapped today, including `src/services/report/**`, `src/types/**`, the unmapped utils, jobs, `src/services/ai/**` and `src/config/**`.

**The threshold.**
1. **More than 20 new code-allowlist entries in total is erosion, not measurement.** The reason: 20 is about 10% of today's 207 entries, and it is roughly what the newly mapped files would carry at the mapped tree's own rate (207 / ~390 ≈ 0.53 a file, times the ~40 files left after the exemption). More than that means the files are more cross-cutting than the tree, and pinning them to one area is forcing a home on them rather than measuring one.
2. **A per-file stop, independent of the total:** a single file that needs more than 4 entries is a cross-area aggregator. It is not forced into an area; it stays on the explicit unmapped list.
3. **A kind stop, independent of the number (as section A of Brief 8 did):** any entry that is Module -> Module (pm, assoc, sales reading each other) stops that file's mapping. No Module -> Module crossing is allowlisted, and ADR-041(c) forbids them; listing one would be exactly the loosening the non-weakening rule exists to stop.

If (1) trips, the mapping is not committed: the rule "an unmapped file fails" is committed with today's unmapped files listed explicitly, shrink-only.

**The count (11:21 EAT): 37 new code-allowlist entries over 16 files. The threshold (20) trips.** Two files also trip the per-file stop (`src/services/jobs/registry.ts` 8, `src/services/report/platform-report.service.ts` 7). No entry is Module -> Module, so the kind stop does not fire. **By my own rule the mapping is not committed on `spike/b9-gu-guards`.** The entries and what they mean are in "Unmapped files: the result" below.
