import type { CompanyTimeZoneReader } from "@/business/core/unit-handover";
import {
  COUNTRY_DEFAULT_TIMEZONES,
  DEFAULT_COMPANY_TIMEZONE,
  isKnownTimeZone,
  isWestOfUtc,
  resolveCompanyTimeZone,
  supportedCompanyTimeZoneList,
} from "@/utils/business-timezone";

/**
 * The Company's time zone: the single source of a Company's day (round 10 R10-G1, G2; R10-R8 to
 * R10-R10; Brief 15 section A). Platform owns Company, so the zone is read, listed and guarded here.
 *
 * - `readCompanyTimeZone` is the core handover's port (Brief 14 G8): core may not read Company.
 * - `companyTimeZone` is what every other area (books, pm, assoc, the jobs) reads.
 * - `assertCompanyTimeZoneWritable` is the rule both write paths call (platform staff's Company
 *   update and the company admin's profile): a zone on the list only, and locked from the Company's
 *   first Journal Entry in any book (R10-R9(a)). Platform may not read books, so "has a Journal
 *   Entry" comes in as a port (`CompanyPostingsReader`), wired by the composition root.
 */

type CompanyReadDb = {
  company: {
    findFirst(args: { where: { id: string }; select: { timezone: true } }): Promise<{ timezone: string | null } | null>;
  };
};

export const readCompanyTimeZone: CompanyTimeZoneReader = async (db, companyId) => {
  const company = await db.company.findFirst({ where: { id: companyId, isDeleted: false }, select: { timezone: true } });
  return company?.timezone ?? null;
};

/** The Company's zone, resolved: its stored name, or Africa/Mogadishu as a logged guard (R10-R8(a)). */
export async function companyTimeZone(db: unknown, companyId: string): Promise<string> {
  const company = await (db as CompanyReadDb).company.findFirst({ where: { id: companyId }, select: { timezone: true } });
  return resolveCompanyTimeZone(company?.timezone);
}

/** What the zone select is fed with (R10-R10(a)): the list, the default, and the country presets. */
export function companyTimeZoneOptions() {
  return {
    zones: supportedCompanyTimeZoneList(),
    defaultZone: DEFAULT_COMPANY_TIMEZONE,
    countryDefaults: COUNTRY_DEFAULT_TIMEZONES,
  };
}

/** True when the Company has at least one Journal Entry in any book (the lock, R10-R9(a)). */
export type CompanyPostingsReader = (db: unknown, companyId: string) => Promise<boolean>;
export type CompanyTimeZonePorts = { hasPostings: CompanyPostingsReader };

export const TIMEZONE_INVALID = "TIMEZONE_INVALID";
export const TIMEZONE_LOCKED = "TIMEZONE_LOCKED";
export const TIMEZONE_UNSUPPORTED = "TIMEZONE_UNSUPPORTED";

export const TIMEZONE_LOCKED_MESSAGE =
  "The time zone cannot be changed: this Company's books already have postings, and every posted date was decided in this zone. Contact support if it is wrong.";

export class CompanyTimeZoneError extends Error {
  constructor(
    readonly code: typeof TIMEZONE_INVALID | typeof TIMEZONE_LOCKED | typeof TIMEZONE_UNSUPPORTED,
    message: string,
  ) {
    super(message);
    this.name = "CompanyTimeZoneError";
  }
}

export function invalidTimeZoneMessage(name: unknown): string {
  return `"${String(name ?? "")}" is not a time zone on the list. Choose one from the list, for example ${DEFAULT_COMPANY_TIMEZONE}.`;
}

export function westOfUtcMessage(name: string): string {
  return `"${name}" is behind UTC. Time zones west of UTC are not supported yet: this version would record their dates a day early. Choose a zone at or east of UTC, for example ${DEFAULT_COMPANY_TIMEZONE}.`;
}

/**
 * A zone a Company may hold: on the list, in its exact case (R10-R10(a)), and not west of UTC
 * (ledger review F3) until stored dates are read by their UTC parts.
 */
export function assertTimeZoneOnList(name: unknown): string {
  if (typeof name !== "string" || !isKnownTimeZone(name)) {
    throw new CompanyTimeZoneError(TIMEZONE_INVALID, invalidTimeZoneMessage(name));
  }
  if (isWestOfUtc(name)) throw new CompanyTimeZoneError(TIMEZONE_UNSUPPORTED, westOfUtcMessage(name));
  return name;
}

/**
 * The write rule, pure (R10-R9(a)). Sending the zone the Company already has is not a change, so a
 * form that re-sends every field still saves after the lock. Returns the zone to write, or
 * undefined when nothing changes.
 */
export function planCompanyTimeZoneWrite(input: { current: string | null | undefined; next: unknown; locked: boolean }): string | undefined {
  if (input.next === undefined || input.next === input.current) return undefined;
  const next = assertTimeZoneOnList(input.next);
  if (input.locked) throw new CompanyTimeZoneError(TIMEZONE_LOCKED, TIMEZONE_LOCKED_MESSAGE);
  return next;
}

/**
 * The service-layer guard both write paths call before writing `Company.timezone` (and the only
 * one: the route alone never decides). The postings read happens only for a real change.
 */
export async function assertCompanyTimeZoneWritable(
  db: unknown,
  ports: CompanyTimeZonePorts,
  input: { companyId: string; current: string | null | undefined; next: unknown },
): Promise<string | undefined> {
  if (input.next === undefined || input.next === input.current) return undefined;
  assertTimeZoneOnList(input.next);
  const locked = await ports.hasPostings(db, input.companyId);
  return planCompanyTimeZoneWrite({ current: input.current, next: input.next, locked });
}
