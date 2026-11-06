/**
 * COMPATIBILITY SHIM (ADR-018: every existing API response is frozen).
 *
 * Phase 0 adds fields to existing collections (personId beside existing references, ADR-003;
 * ownerShare, ADR-042). Prisma returns every scalar field by default, so without this list each
 * handler that sends a raw row would gain new keys and its response would change shape.
 *
 * This is the ONE named place that hides them. It is passed as the client-wide `omit` to every
 * PrismaClient the app builds (src/lib/prisma.ts) and to the golden-master harness client, so the
 * harness tests the same client configuration production runs. Code that needs one of these fields
 * asks for it explicitly (`select: { personId: true }` or `omit: { personId: false }`).
 *
 * Deliberate, temporary debt: at the end of Phase 1 the human decides whether the frontend moves
 * onto the new shapes or this shim stays (ADR-018 exit condition).
 */
export const FROZEN_RESPONSE_OMIT = {
  tenant: { personId: true },
  ownership: { personId: true, ownerShare: true },
} as const;
