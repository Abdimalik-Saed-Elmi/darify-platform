/**
 * Prisma-on-MongoDB filters that also match documents where the field was
 * never written (records created before the field existed). A plain
 * `field: null` or `field: { not: true }` skips those documents.
 */

/** Field is false, or missing. Use inside an `AND: [...]`. */
export function notTrue(field: string) {
  return { OR: [{ [field]: false }, { [field]: { isSet: false } }] };
}

/** Field is null, or missing. Use inside an `AND: [...]`. */
export function nullOrUnset(field: string) {
  return { OR: [{ [field]: null }, { [field]: { isSet: false } }] };
}

/**
 * Not cancelled by a Reversal (cancelledAt null or missing). Use inside an
 * `AND: [...]` on Expenses so cancelled ones count nowhere.
 */
export function notCancelled() {
  return nullOrUnset("cancelledAt");
}
