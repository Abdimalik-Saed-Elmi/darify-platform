/**
 * The path NestJS serves for platform's owner login, written ONCE (ADR-060): admin mount only, behind the admin mount's
 * guards alone (src/routes/nest/binders/property.ts). It was the last route of Person.Routes.ts; the Person's own routes
 * are core's (src/business/core/person).
 */
export const PERSON_OWNER_LOGIN_ROUTE = "api/v1/admin/persons/:personId/owner-login";
