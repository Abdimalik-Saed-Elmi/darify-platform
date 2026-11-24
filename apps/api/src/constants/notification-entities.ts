/**
 * Values stored on `OutboundMessage.relatedType` / `SmsMessage` related entity
 * fields: which record a Message was about.
 */
export const RELATED_ENTITY_MAINTENANCE_REQUEST = 'MAINTENANCE_REQUEST';
export const RELATED_ENTITY_LEASE = 'LEASE';
export const RELATED_ENTITY_INVOICE = 'INVOICE';
/** A Payment (FinancialPayment) — its Receipt. */
export const RELATED_ENTITY_PAYMENT = 'PAYMENT';
export const RELATED_ENTITY_UTILITY_BILL = 'UTILITY_BILL';
export const RELATED_ENTITY_UTILITY_UNIT_STATEMENT = 'UTILITY_UNIT_STATEMENT';
/** Legacy — older SMS rows only. */
export const RELATED_ENTITY_RENT_PAYMENT = 'RENT_PAYMENT';
/** Legacy — older SMS rows only. */
export const RELATED_ENTITY_RENT_SCHEDULE = 'RENT_SCHEDULE';
/** An Owner Invoice (owner service charge bill, ADR 0004). */
export const RELATED_ENTITY_OWNER_INVOICE = 'OWNER_INVOICE';
/** An Owner Invoice Payment — its Receipt. */
export const RELATED_ENTITY_OWNER_INVOICE_PAYMENT = 'OWNER_INVOICE_PAYMENT';
