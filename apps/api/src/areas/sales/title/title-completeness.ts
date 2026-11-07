/**
 * The completeness score of a title evidence chain (Brief 8 section H). Pure: no Prisma client.
 *
 * Deterministic: the same chain always gives the same score. It reads no clock, so a tax receipt
 * is "current" when it is dated on or after the current owner's acquisition, not "this year".
 * Explainable: every point comes from one named check below, and every check that is not met says
 * in words what is missing.
 *
 * The weights are user-visible, so they are a round 6 candidate (docs/briefs/b8/H-report.md).
 * They sum to 100. The order of the table is the order a buyer reads the result in.
 */
import { identityKeys, validCoordinates, MATCH_THRESHOLDS } from "./title-match-rules";

export type CompletenessCheckKey =
  | "CURRENT_OWNER"
  | "PRIOR_OWNER"
  | "LINKS_DATED"
  | "LINKS_CONTINUOUS"
  | "OWNERS_IDENTIFIED"
  | "TRANSFER_DOCUMENTS"
  | "WITNESSES"
  | "ELDERS_APPROVAL"
  | "MUNICIPAL_APPROVAL"
  | "TAX_RECEIPT"
  | "COORDINATES"
  | "PLOT_IDENTIFIED";

/** The weights, in one place. Sum: 100. */
export const COMPLETENESS_WEIGHTS: Readonly<Record<CompletenessCheckKey, number>> = {
  CURRENT_OWNER: 10,
  PRIOR_OWNER: 10,
  LINKS_DATED: 10,
  LINKS_CONTINUOUS: 5,
  OWNERS_IDENTIFIED: 10,
  TRANSFER_DOCUMENTS: 10,
  WITNESSES: 10,
  ELDERS_APPROVAL: 10,
  MUNICIPAL_APPROVAL: 10,
  TAX_RECEIPT: 5,
  COORDINATES: 5,
  PLOT_IDENTIFIED: 5,
};

/** Grades shown beside the number. */
export const COMPLETENESS_GRADES = [
  { min: 80, grade: "WELL_EVIDENCED" },
  { min: 50, grade: "PARTLY_EVIDENCED" },
  { min: 1, grade: "POORLY_EVIDENCED" },
  { min: 0, grade: "NO_EVIDENCE" },
] as const;
export type CompletenessGrade = (typeof COMPLETENESS_GRADES)[number]["grade"];

/** Witnesses needed on every transfer. */
export const WITNESSES_PER_TRANSFER = 2;
/** Consecutive owners' dates may be this far apart and still meet (informal deeds are dated loosely). */
export const CONTINUITY_GAP_DAYS = 31;

export type EvidenceKind =
  | "SALE_DEED"
  | "WITNESS"
  | "ELDERS_APPROVAL"
  | "MUNICIPAL_APPROVAL"
  | "TAX_RECEIPT"
  | "COORDINATE_SURVEY"
  | "IDENTITY_DOCUMENT"
  | "OTHER";

export type ChainForScore = {
  latitude?: number | null;
  longitude?: number | null;
  coordinateAccuracyM?: number | null;
  plotNumber?: string | null;
  parcelNumber?: string | null;
  addressId?: string | null;
  links: Array<{
    id: string;
    sequence: number;
    ownerName?: string | null;
    owner: { id?: string | null; nationalId?: string | null; passportNumber?: string | null } | null;
    acquiredOn: Date | null;
    relinquishedOn: Date | null;
  }>;
  evidence: Array<{
    kind: EvidenceKind;
    linkId?: string | null;
    documentId?: string | null;
    issuedOn?: Date | null;
    /** For a witness: the witness Person's identity details (and id, when known). */
    person?: { id?: string | null; nationalId?: string | null; passportNumber?: string | null } | null;
  }>;
};

export type CompletenessCheck = {
  key: CompletenessCheckKey;
  weight: number;
  earned: number;
  met: boolean;
  /** What the check asks for, in words. */
  asks: string;
  /** What is missing, in words; null when met. */
  missing: string | null;
};

export type CompletenessResult = {
  score: number;
  outOf: 100;
  grade: CompletenessGrade;
  checks: CompletenessCheck[];
  /** The `missing` lines of every unmet check, in table order. */
  missing: string[];
};

const DAY_MS = 86_400_000;

export function scoreTitleChain(chain: ChainForScore | null): CompletenessResult {
  const links = [...(chain?.links ?? [])].sort((a, b) => a.sequence - b.sequence);
  const evidence = chain?.evidence ?? [];
  // ----- brief 9 SA (review A3 H-12) -----
  // A document backs one item of evidence. One that is attached to several items backs none of
  // them, whatever their order, so one holiday photo cannot stand behind a deed and two witnesses.
  const uses = new Map<string, number>();
  for (const e of evidence) if (e.documentId) uses.set(e.documentId, (uses.get(e.documentId) ?? 0) + 1);
  const sharedDocs = new Set([...uses].filter(([, n]) => n > 1).map(([id]) => id));
  const hasDoc = (e: (typeof evidence)[number]) => !!e.documentId && !sharedDocs.has(e.documentId);
  const sharedNote = (kinds: EvidenceKind[]) =>
    evidence.some((e) => kinds.includes(e.kind) && !!e.documentId && sharedDocs.has(e.documentId))
      ? " A document attached to more than one item of evidence backs none of them."
      : "";
  // ----- end brief 9 SA -----
  const withDoc = (kind: EvidenceKind) => evidence.filter((e) => e.kind === kind && hasDoc(e));
  const name = (l: (typeof links)[number]) => l.ownerName || `owner ${l.sequence}`;
  const transfers = links.slice(1); // every link after the first is a transfer into its owner
  const current = links[links.length - 1];

  const checks: Array<Omit<CompletenessCheck, "weight" | "earned">> = [];
  const add = (key: CompletenessCheckKey, asks: string, missing: string | null) => checks.push({ key, met: missing === null, asks, missing });

  add("CURRENT_OWNER", "The current owner (the seller) is recorded.", links.length ? null : "No owner is recorded on the chain.");
  add(
    "PRIOR_OWNER",
    "At least one prior owner is recorded, so the seller's title has a source.",
    links.length >= 2 ? null : "No prior owner is recorded: nothing shows where the seller's title came from.",
  );

  const undated = links.filter((l, i) => !l.acquiredOn || (i < links.length - 1 && !l.relinquishedOn));
  add(
    "LINKS_DATED",
    "Every owner has the date they acquired it, and every prior owner the date they gave it up.",
    !links.length ? "No owners, so no dates." : undated.length ? `Dates missing for: ${undated.map(name).join(", ")}.` : null,
  );

  const breaks: string[] = [];
  for (let i = 1; i < links.length; i++) {
    const prev = links[i - 1];
    const next = links[i];
    if (!prev.relinquishedOn || !next.acquiredOn) continue; // reported by LINKS_DATED
    const gap = (next.acquiredOn.getTime() - prev.relinquishedOn.getTime()) / DAY_MS;
    if (Math.abs(gap) > CONTINUITY_GAP_DAYS) {
      breaks.push(`${name(prev)} to ${name(next)} (${Math.round(gap)} days ${gap > 0 ? "gap" : "overlap"})`);
    }
  }
  add(
    "LINKS_CONTINUOUS",
    `Each owner's title begins within ${CONTINUITY_GAP_DAYS} days of the previous owner's ending: no gap and no overlap.`,
    links.length < 2 ? "Fewer than two owners, so continuity cannot be shown." : undated.length ? "Undated owners, so continuity cannot be shown." : breaks.length ? `The chain breaks between ${breaks.join("; ")}.` : null,
  );

  const unidentified = links.filter((l) => !l.owner || identityKeys(l.owner).length === 0);
  add(
    "OWNERS_IDENTIFIED",
    "Every owner has a national ID or passport number on their Person record.",
    !links.length ? "No owners, so no identities." : unidentified.length ? `No identity number for: ${unidentified.map(name).join(", ")}.` : null,
  );

  // Brief 9 SA (review A3 H-12): only a sale deed is a transfer document; an OTHER document is not.
  const undocumented = transfers.filter((l) => !evidence.some((e) => e.linkId === l.id && hasDoc(e) && e.kind === "SALE_DEED"));
  add(
    "TRANSFER_DOCUMENTS",
    "Every transfer has a sale deed behind it, with its stored document.",
    !transfers.length
      ? "No transfers are recorded."
      : undocumented.length
        ? `No sale deed for the transfer to: ${undocumented.map(name).join(", ")}.${sharedNote(["SALE_DEED"])}`
        : null,
  );

  // Brief 9 SA (review A3 H-12): witnesses are counted once each (one Person, or two Person rows
  // sharing an identity number), and a party to the transfer (its buyer or its seller) is no witness.
  type WitnessPerson = NonNullable<(typeof evidence)[number]["person"]>;
  type Party = { id?: string | null; nationalId?: string | null; passportNumber?: string | null } | null | undefined;
  const sameAs = (p: WitnessPerson, q: Party) =>
    !!q && ((!!p.id && p.id === q.id) || identityKeys(p).some((k) => identityKeys(q).includes(k)));
  const witnessesOf = (l: (typeof links)[number], i: number) => {
    const parties = [l.owner, links[i - 1]?.owner];
    const counted: WitnessPerson[] = [];
    for (const e of evidence) {
      if (e.kind !== "WITNESS" || e.linkId !== l.id || !hasDoc(e) || !e.person || identityKeys(e.person).length === 0) continue;
      if (parties.some((q) => sameAs(e.person!, q))) continue;
      if (counted.some((c) => sameAs(e.person!, c))) continue;
      counted.push(e.person);
    }
    return counted.length;
  };
  const thinlyWitnessed = links.filter((l, i) => i > 0 && witnessesOf(l, i) < WITNESSES_PER_TRANSFER);
  add(
    "WITNESSES",
    `Every transfer has at least ${WITNESSES_PER_TRANSFER} different witnesses, none of them a party to it, each with an identity number and a stored identity document.`,
    !transfers.length
      ? "No transfers, so no witnesses."
      : thinlyWitnessed.length
        ? `Fewer than ${WITNESSES_PER_TRANSFER} identified witnesses for the transfer to: ${thinlyWitnessed.map(name).join(", ")}.${sharedNote(["WITNESS"])}`
        : null,
  );

  add("ELDERS_APPROVAL", "An elders' approval, with its document.", withDoc("ELDERS_APPROVAL").length ? null : `No elders' approval with a document.${sharedNote(["ELDERS_APPROVAL"])}`);
  add("MUNICIPAL_APPROVAL", "A municipal approval, with its document.", withDoc("MUNICIPAL_APPROVAL").length ? null : `No municipal approval with a document.${sharedNote(["MUNICIPAL_APPROVAL"])}`);

  const since = current?.acquiredOn ?? null;
  const currentTax = withDoc("TAX_RECEIPT").filter((e) => !!e.issuedOn && (!since || e.issuedOn.getTime() >= since.getTime()));
  add(
    "TAX_RECEIPT",
    "A property-tax receipt, with its document, dated on or after the current owner acquired it.",
    currentTax.length
      ? null
      : withDoc("TAX_RECEIPT").length
        ? "Tax receipts are recorded, but none is dated since the current owner acquired it."
        : `No tax receipt with a document.${sharedNote(["TAX_RECEIPT"])}`,
  );

  const coords = { latitude: chain?.latitude ?? NaN, longitude: chain?.longitude ?? NaN, accuracyM: chain?.coordinateAccuracyM ?? null };
  const coordinatesOk = validCoordinates(coords) && (coords.accuracyM === null || coords.accuracyM <= MATCH_THRESHOLDS.sameLocationRadiusM);
  add(
    "COORDINATES",
    `Coordinates are recorded, to within ${MATCH_THRESHOLDS.sameLocationRadiusM} m when their accuracy is known.`,
    coordinatesOk ? null : validCoordinates(coords) ? `The coordinates' recorded accuracy (${coords.accuracyM} m) is worse than ${MATCH_THRESHOLDS.sameLocationRadiusM} m.` : "No coordinates.",
  );

  add(
    "PLOT_IDENTIFIED",
    "A plot number, a parcel number or an Address identifies the plot.",
    chain?.plotNumber || chain?.parcelNumber || chain?.addressId ? null : "No plot number, parcel number or Address.",
  );

  const full: CompletenessCheck[] = checks.map((c) => ({ ...c, weight: COMPLETENESS_WEIGHTS[c.key], earned: c.met ? COMPLETENESS_WEIGHTS[c.key] : 0 }));
  const score = full.reduce((s, c) => s + c.earned, 0);
  const grade = COMPLETENESS_GRADES.find((g) => score >= g.min)!.grade;
  return { score, outOf: 100, grade, checks: full, missing: full.filter((c) => !c.met).map((c) => c.missing!) };
}
