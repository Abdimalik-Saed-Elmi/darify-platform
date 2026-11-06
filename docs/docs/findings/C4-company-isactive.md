# C4: does an update that omits `isActive` disable a Company?

**Date:** 2026-11-06 · **Answers:** round 2 Q12(e) C4 (ADR-047) · **Method:** read-only code reading. An agent traced it, and I re-read the key lines.

## Verdict: LATENT. It stays off Tier 2.

**The API does disable on omission.** But **every current UI path sends `isActive`**, so nothing disables a Company today. By the rule in ADR-047 ("if it does not [always send it], it moves to Tier 2"), it does not move to Tier 2. It goes on the Phase 1 backlog as a latent defect, with the one-line fix below.

## Evidence [E]

- **Handler.** `Backend/src/controller/global/company/CompanyController.ts:513`, inside `updateCompany`:
  ```ts
  isActive: req.body.isActive === "true" || req.body.isActive === true,
  ```
  If the field is missing, this gives `false`, not `undefined`.
  - The filter at lines 527–532 drops only `undefined` values.
  - `isActive` is in `COMPANY_UPDATE_PRISMA_KEYS` (line 498).
  - So `prisma.company.update` writes `isActive: false`.
- **Who can reach it.** Only `PUT /api/v1/global/company/update/:id` (`routes/global/index.ts:48`), behind `authorize(UserRole.GLOBAL_ADMIN)`. That means platform staff only.
  - A company admin can't reach it. Company admins edit their profile through `admin/setting/CompanyProfileController.ts`, whose schema has no `isActive`.
  - No service or script calls `updateCompany`.
- **The only UI caller** is `Frontend/app/dashboard/global/(pages)/companies/(pages)/[id]/edit/page.tsx`.
  - Line 205 always appends `isActive` (`data.isActive ? "true" : "false"`).
  - The field is required in the form state, defaults to `true`, and is loaded from `c.isActive ?? true`.
  - The form isn't rendered until the Company has loaded.
- **Live code.** The handler and route are identical at `aebf690`. The frontend is the same as `fr-skyproperty` main.

## The risk that remains [I]

- Any **direct API call** by platform staff that omits the field would silently disable the Company: a script, Postman, a future UI, or a partial update.
- `createCompany` has the same expression at line 77. It is harmless there, because line 208 falls back to `body.isActive ?? true`.

## Fix (Phase 1 backlog; it can ride with Tier 2 if convenient)

```ts
...(req.body.isActive !== undefined
  ? { isActive: req.body.isActive === "true" || req.body.isActive === true }
  : {}),
```
The test: an update without `isActive` leaves the stored value unchanged. The toggle route (`toggle-status`) is unaffected.
