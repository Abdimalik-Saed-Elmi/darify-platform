# #168 item 6: `liveUnits` is company-wide. Needs an owner ruling, not changed here

**What the issue says.** When a manager scoped to some buildings deletes a unit type, the refusal counts that type's live Units across the whole Company. So the manager can be told to reassign Units they cannot reach.

**NestJS (main 41544d87).**
- `apps/api/src/areas/core/unit-type/application/edit-unit-types.ts:75`: `countLiveUnits(input.companyId, input.unitTypeId)`. It takes no actor scope.
- `apps/api/src/areas/core/unit-type/infrastructure/prisma-unit-type.repository.ts:57`: `unit.count({ where: { companyId, unitTypeId, isDeleted: false } })`. This counts every building in the Company.
- `apps/api/src/areas/core/unit-type/application/unit-type-access.ts:26-31`: any MANAGER with at least one building may delete a unit type. The type is a Company-wide catalogue entry, not a building's.
- `apps/api/src/areas/core/unit/application/edit-units.ts:192`: the reassignment (`POST /units/bulk-assign-type`) does check the manager's scope. A Unit outside their buildings is refused, so this manager cannot clear the 409 alone.

**Express (the #146 pin 1e168e69, the last Express unit-type code).**
- `apps/api/src/routes/manager/Manager.Routes.ts:85`: `router.use("/unit-types", unitTypeCompanyRoutes)`. This is the admin router itself. `requireManagerScope` (line 58) adds no building filter to it.
- `apps/api/src/controller/admin/unit-type/UnitTypeCompanyController.ts:414-445` (`deleteCompanyUnitType`): it finds the type by `{ id, companyId, isDeleted: false }` and soft-deletes it (`isDeleted: true, isActive: false`, line 441). There is **no count of Units at all**, so it is not building-scoped either. Any manager could delete a Company-wide type that Units in any building still used.

**Finding.** Express was Company-wide too. A manager acted on the Company's catalogue with no building scope, and nothing was counted. The in-use refusal and its count are #146's ruled product change (7 Dec, item 1). They count what the deletion would actually orphan, which is the Company's Units. Following the task's rule, existing behaviour is not changed in this PR.

**The owner's question.** When a building-scoped manager deletes a unit type that Units outside their buildings use, should they:
- (a) keep today's answer: a 409 with the Company-wide count, and only an administrator can clear it;
- (b) get a 409 that says some of those Units are outside their buildings (the Company-wide count, worded for the manager); or
- (c) be refused deletion of unit types altogether? Express let every manager delete them.

I'd recommend (b). It changes only the words of the 409, it never under-counts what deletion would orphan, and it tells the manager why they cannot clear it.
