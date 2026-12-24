import type { Prisma } from '@prisma/client';

/**
 * ADR-018 compatibility shim, part 1: fields Phase 0 adds to EXISTING models, hidden from every
 * query result unless a query selects them by name (`select: { field: true }` or
 * `omit: { field: false }`).
 *
 * Every existing API response is frozen (ADR-018). Many handlers return whole records
 * (`findMany` with no `select`, `include: { unit: true }`), so a new scalar on Unit or Building
 * would otherwise appear in their JSON. Listing it here keeps those responses exactly as they were,
 * in one named place, and the code that needs a new field asks for it explicitly.
 *
 * Exit condition (ADR-018): at the end of Phase 1 the human decides whether the frontend moves onto
 * the new shapes; entries leave this list then.
 */
export const FROZEN_RESPONSE_OMIT = {
  // propertyId: Phase 0 step 3 (ADR-006). addressId: Phase 0 step 4 (ADR-029).
  building: { propertyId: true, addressId: true },
  unit: { propertyId: true },
  // personId: Phase 0 step 5, beside the existing userId (ADR-003). Folded in from step 5's own
  // src/lib/frozen-responses.ts (330aaf2), which is not kept: one hiding list, not two (round 4 Q4-8).
  tenant: { personId: true },
  // personId and ownerShare (Owner's Share, basis points): Phase 0 step 6 (ADR-004, ADR-042).
  // ----- brief 9 B1 -----: residualShareHolder and ownerShareParts (D8, R6-C-1), added in place:
  // one `ownership` key, never a second (a second would un-hide personId and ownerShare).
  ownership: { personId: true, ownerShare: true, residualShareHolder: true, ownerShareParts: true },
  // ----- brief 8 section E -----
  // bookRef: the association's Book (contract A7, ADR-009); never set on the Company's own Book.
  account: { bookRef: true },
  ledgerAccount: { bookRef: true },
  journalEntry: { bookRef: true },
  // ----- brief 9 SW -----
  // relatedEntityType: what an SMS is about, so a switched-off Module's SMS can be left out of lists.
  smsMessage: { relatedEntityType: true },
  // ----- end brief 9 SW -----
  // ----- brief 9 AC -----
  // visibility: "PRIVATE" for an object stored private (ADR-047(b), R6-H-6). Document existed
  // before Brief 8; CompanyController's `documents: true` reads would otherwise return it.
  document: { visibility: true },
  // ----- end brief 9 AC -----
  journalLine: { bookRef: true, fundRef: true }, // fundRef: brief 9 AS (A1 C-6), edited in place
  // ----- brief 15 C -----
  // fromHoldingDeposit: a holding deposit transferred onto a Lease's deposit Invoice (R10-R4 (a)).
  // Payments are returned whole by many handlers; the readers that need the flag ask for it.
  financialPayment: { fromHoldingDeposit: true },
  // refundClaimedAt: the one refund of a WaafiPay payment; the status endpoints return the row whole.
  waafiPayTransaction: { refundClaimedAt: true },
  // sessionVersion (migration 0009): the number a login's tokens carry. Handlers return logins whole; the sign-in
  // check and the code that signs a token ask for it by name.
  // failedSignIns and signInLockedUntil (migration 0010): the lock after wrong passwords, read by sign-in by name.
  // The authenticator app's fields (migration 0012): sealed secrets, the last step, the recovery codes' HMAC. Never in
  // a response; the sign-in and src/platform/authenticator-app/ ask for them by name.
  // password: sign-in (AuthController.login) and the two ways a login changes its own password ask for it by name.
  user: {
    password: true,
    sessionVersion: true,
    failedSignIns: true,
    signInLockedUntil: true,
    appSecret: true,
    appPendingSecret: true,
    appEnabledAt: true,
    appLastStep: true,
    appRecoveryCodes: true,
  },
  // ----- the fifth of the owner's five paths, 18 November 2026 -----
  // The recovery's own record (recoveredAt, recoveredAmount, recoveredByPayrollLineId). SalaryAdvance
  // is returned WHOLE by three handlers - GET /advances, GET /advances/:id and the POST that creates
  // one - so under ADR-018 these are hidden unless a reader asks for them by name. The catch-up does,
  // with an explicit select, which a global omit does not affect. Found by review: the precedent
  // directly above is there for exactly this reason and I had not followed it.
  salaryAdvance: { recoveredAt: true, recoveredAmount: true, recoveredByPayrollLineId: true },
  // ----- end brief 15 C -----
  // ----- brief 17 -----
  // The Building's map pin on its Address (R10-C5): the title chain returns Address rows whole, and
  // no existing response gains a field. The pin reader asks for these by name.
  address: { latitude: true, longitude: true, coordinateAccuracyM: true, coordinateDecimals: true },
  // ----- end brief 17 -----
} satisfies Prisma.GlobalOmitConfig;

/**
 * Construction options shared by the app's client (src/lib/prisma.ts) and the golden-master
 * harness's client (scripts/golden-master/run.ts), so the harness runs the same client the app does.
 */
export const sharedPrismaClientOptions = {
  // Atlas round-trips are slow; the 5s default expires multi-step transactions.
  transactionOptions: { maxWait: 10_000, timeout: 20_000 },
  omit: FROZEN_RESPONSE_OMIT,
} satisfies Prisma.PrismaClientOptions;
