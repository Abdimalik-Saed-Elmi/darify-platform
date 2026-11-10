// ===== STUB of section B (contract) =====
// Section B owns the period-apportionment function (ADR-046, M6-Q3). The
// contract names no interface for it, so section C writes against the one
// below and says so in its report. Integration drops this file in favour of
// B's; if B's signature differs, levy-run.service.ts's one call adapts.
//
// Behaviour of the stub (the smallest reading of ADR-046):
// - WHOLE_PERIOD: the period goes wholly to the Ownerships holding the Unit on
//   its first day, weighted by Owner's Share.
// - PRO_RATA: each Ownership is weighted by Owner's Share × days held in the
//   period (an Ownership holds [startDate, endDate), endDate exclusive).

export type PeriodApportionment = "WHOLE_PERIOD" | "PRO_RATA";

export type OwnershipSpan = {
  personId: string;
  /** Owner's Share in basis points (10000 = 100%). */
  ownerShare: number;
  startDate: Date;
  endDate: Date | null;
};

export type OwnerWeight = { personId: string; weight: number };

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Who carries a Unit's charge for a period, and with what integer weight.
 * `periodEnd` is the period's last day (inclusive), as PM's billing periods
 * are. Weights of the same Person are added together.
 */
export function apportionPeriodOwners(
  mode: PeriodApportionment,
  period: { periodStart: Date; periodEnd: Date },
  spans: OwnershipSpan[],
): OwnerWeight[] {
  const from = period.periodStart.getTime();
  const to = period.periodEnd.getTime() + DAY_MS; // exclusive
  const byPerson = new Map<string, number>();
  for (const s of spans) {
    const start = s.startDate.getTime();
    const end = s.endDate ? s.endDate.getTime() : Infinity;
    let weight = 0;
    if (mode === "WHOLE_PERIOD") {
      if (start <= from && end > from) weight = s.ownerShare;
    } else {
      const days = Math.max(0, Math.round((Math.min(end, to) - Math.max(start, from)) / DAY_MS));
      weight = s.ownerShare * days;
    }
    if (weight > 0) byPerson.set(s.personId, (byPerson.get(s.personId) ?? 0) + weight);
  }
  return [...byPerson.entries()].map(([personId, weight]) => ({ personId, weight }));
}
