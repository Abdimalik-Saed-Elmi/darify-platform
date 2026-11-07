# Brief 8, section A: report (draft in progress)

## Item 1: erosion threshold, written BEFORE the count

Written at 06:17 local (clock of this machine), before `npx vitest run src/architecture` was run with the branch folder mapped.

**Disclosure of what I had seen before writing this.** I had read R5-P-3 (which predicts "its existing Building and StaffAssignment reads") and had run one grep of `prisma.<model>` / `tx.<model>` in `src/controller/admin/branch/*.ts`, which showed `user`, `building` and `staffAssignment`, plus its six import lines (`@/lib/prisma`, `@/utils/logger`, `@prisma/client`, `@/controller/global/audit/AuditLogController`, express, bcryptjs). So I expected 2 entries before writing the number. The threshold is set with that expectation known; it is not blind.

**Threshold: more than 6 new allowlist entries is erosion, not measurement.** Reason: the nearest comparable file already under the check, `src/controller/admin/user/CompanyUsers.Controller.ts` (the company screen's identity writer, same role, mapped to platform), carries 6 entries. The branch folder is three files and 517 lines, and only one of them has any code. A count above the sibling's means the folder is being used to absorb crossings, not that its real reads are being recorded. A second condition, independent of the number: **any entry that is a write into another area's model, or an import of another area's code (not a model read), is also a stop**, because the R5-C-8 basis ("a snapshot of crossings newly brought under the check") covers existing reads being measured, not new kinds of dependency.

The count follows below this line once taken.

**The count (06:31), `npx vitest run src/architecture` with `src/controller/admin/branch/**` mapped to platform on `9043585`: 3 new entries, 54/55.**

| # | Key the test reports | Kind |
|---|---|---|
| 1 | `src/controller/admin/branch/Branch.Controller.ts -> import:src/controller/admin/building/BuildingController.ts` | **import of core code.** The file is 9 lines, a pure re-export of seven core Building handlers under "branch" names (the legacy `/branches` routes) |
| 2 | `src/controller/admin/branch/BranchUsers.Controller.ts -> model:Building` | read (`prisma.building.findFirst` at :38, :142, :260, :378) |
| 3 | `src/controller/admin/branch/BranchUsers.Controller.ts -> model:StaffAssignment` | **write** (`tx.staffAssignment.create` at :194) |

3 is under the number (6). **But both of my pre-registered second conditions fire:** entry 1 is an import of another area's code, and entry 3 is a write into another area's model. So by my own rule, written before the count, this is a stop: **the mapping is not committed on `spike/b8-a-round5`.**
