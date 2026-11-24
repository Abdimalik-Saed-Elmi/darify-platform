/**
 * WHAT A MESSAGE LOG KEEPS OF A SECRET: A MARKER (the owner, 18 November 2026, 20:15 section 2.1).
 *
 * "Nobody needs to read a one-time URL back out of a log." The logged senders (`sendSmsLogged`,
 * `sendWhatsAppLogged`) persist the body of everything they send, and staff read and SEARCH those
 * rows (`body: { contains: search }`), so a secret in a body was a secret a company admin could find.
 *
 * THE CALLER ASKS; THE SENDER DOES NOT GUESS. A sender is handed `redactInLog`, the exact string that
 * must not be kept and the marker that stands in its place, by the one caller that knows it has put
 * a secret in the body. With no `redactInLog` nothing here runs and every other message is stored
 * exactly as it was. It is not driven by the message's kind because these senders are platform's and
 * the kinds are the modules' own: a sender that recognised "RESERVATION_LINK" would have to find the
 * token by the shape of a URL another area builds, and would keep the secret, silently, the day that
 * shape changed. An exact value cannot drift.
 *
 * ONLY WHAT IS STORED. The provider is always handed the real body; this is applied to the rows.
 * NOTHING ALREADY STORED IS TOUCHED: rows written before this existed keep whatever they hold.
 */
export type LogRedaction = {
  /** The exact secret as it appears in the message. An empty value is ignored. */
  value: string;
  /** What the log keeps in its place. */
  marker: string;
};

/** The text as a log may keep it. With nothing to redact it is the same string, untouched. */
export function redactForLog(text: string, redactions?: readonly LogRedaction[] | null): string {
  if (!redactions?.length) return text;
  let out = text;
  for (const r of redactions) {
    if (!r.value) continue;
    out = out.split(r.value).join(r.marker);
  }
  return out;
}

/**
 * A provider's answer as a log may keep it: every string in it, at any depth, through `redactForLog`.
 * A provider that echoes the message back must not put the secret into the row by another door.
 */
export function redactJsonForLog<T>(value: T, redactions?: readonly LogRedaction[] | null): T {
  if (!redactions?.length) return value;
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return redactForLog(v, redactions);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [redactForLog(k, redactions), walk(x)]));
    return v;
  };
  return walk(value) as T;
}
