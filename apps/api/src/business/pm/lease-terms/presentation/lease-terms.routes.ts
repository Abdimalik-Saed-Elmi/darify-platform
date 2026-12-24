/**
 * The path NestJS serves for a Company's lease terms, written ONCE (ADR-060), admin mount only and behind no pm write gate, as on Express.
 * src/routes/nest/binders/admin-settings.ts puts the admin mount's guards in front of exactly this path.
 */
export const LEASE_TERMS_ROUTE = "api/v1/admin/settings/lease-terms";
