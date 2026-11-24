// Follows: app/dashboard/admin/financial/_components/types.ts (route-local types, query keys and tones; catalogue rows 27-32, pattern 24)
// Shapes of GET /api/v1/admin/sales/title/units/:unitId/chain, as the API returns them. Nothing here is computed.

export type EvidenceKind =
  | "SALE_DEED"
  | "WITNESS"
  | "ELDERS_APPROVAL"
  | "MUNICIPAL_APPROVAL"
  | "TAX_RECEIPT"
  | "COORDINATE_SURVEY"
  | "IDENTITY_DOCUMENT"
  | "OTHER";

export const EVIDENCE_KINDS: { value: EvidenceKind; label: string }[] = [
  { value: "SALE_DEED", label: "Sale deed" },
  { value: "WITNESS", label: "Witness" },
  { value: "ELDERS_APPROVAL", label: "Elders' approval" },
  { value: "MUNICIPAL_APPROVAL", label: "Municipal approval" },
  { value: "TAX_RECEIPT", label: "Tax receipt" },
  { value: "COORDINATE_SURVEY", label: "Coordinate survey" },
  { value: "IDENTITY_DOCUMENT", label: "Identity document" },
  { value: "OTHER", label: "Other" },
];

export const evidenceKindLabel = (kind: string) => EVIDENCE_KINDS.find((k) => k.value === kind)?.label ?? kind;

export const ACQUIRED_BY: { value: string; label: string }[] = [
  { value: "PURCHASE", label: "Purchase" },
  { value: "INHERITANCE", label: "Inheritance" },
  { value: "GIFT", label: "Gift" },
  { value: "ALLOCATION", label: "Allocation" },
  { value: "OTHER", label: "Other" },
];

export type PersonView = {
  id: string;
  name: string | null;
  idType: string | null;
  nationalId: string | null;
  passportNumber: string | null;
  phone: string | null;
  /** True for the Company's own Person: the company itself as a title owner (Brief 16). */
  isCompanySelf?: boolean;
};

export type TitleDocument = {
  id: string;
  name: string;
  fileName: string | null;
  type: string;
  /** A signed link (300 s), a file:// link in the demo, or null: treated as "not available" (R9-14). */
  url: string | null;
  fileType: string | null;
  uploadedAt: string;
  isDeleted: boolean;
  visibility: string | null;
};

export type TitleLink = {
  id: string;
  sequence: number;
  ownerPersonId: string;
  acquiredOn: string | null;
  acquiredOnPrecision: string | null;
  relinquishedOn: string | null;
  relinquishedOnPrecision: string | null;
  acquiredBy: string | null;
  note: string | null;
  owner: PersonView | null;
};

export type TitleEvidence = {
  id: string;
  titleLinkId: string | null;
  kind: EvidenceKind;
  issuedOn: string | null;
  reference: string | null;
  issuer: string | null;
  note: string | null;
  person: PersonView | null;
  document: TitleDocument | null;
};

export type CompletenessCheck = {
  key: string;
  weight: number;
  earned: number;
  met: boolean;
  asks: string;
  missing: string | null;
};

export type Completeness = {
  score: number;
  outOf: number;
  grade: "WELL_EVIDENCED" | "PARTLY_EVIDENCED" | "POORLY_EVIDENCED" | "NO_EVIDENCE";
  checks: CompletenessCheck[];
  missing: string[];
};

export type TitleChainView = {
  chain: {
    id: string;
    unitId: string;
    plotNumber: string | null;
    parcelNumber: string | null;
    plotDescription: string | null;
    latitude: number | null;
    longitude: number | null;
    coordinateAccuracyM: number | null;
    coordinateDecimals: number | null;
    addressId: string | null;
    createdAt: string;
  };
  unit: { id: string; unitNumber: string; buildingId: string | null; propertyId: string | null } | null;
  address: { locality?: string | null; line?: string | null; street?: string | null; city?: string | null; state?: string | null; country?: string | null } | null;
  links: TitleLink[];
  evidence: TitleEvidence[];
  completeness: Completeness;
};

/** Grade headline: tone under pattern 14 (business-kit StatusPill tones). */
export const GRADE_LABEL: Record<Completeness["grade"], string> = {
  WELL_EVIDENCED: "Well evidenced",
  PARTLY_EVIDENCED: "Partly evidenced",
  POORLY_EVIDENCED: "Poorly evidenced",
  NO_EVIDENCE: "No evidence",
};
export const GRADE_TONE: Record<Completeness["grade"], "success" | "warning" | "danger"> = {
  WELL_EVIDENCED: "success",
  PARTLY_EVIDENCED: "warning",
  POORLY_EVIDENCED: "danger",
  NO_EVIDENCE: "danger",
};

/** Query keys are plain strings (pattern 24). */
export const titleKeys = {
  chain: (unitId: string) => ["title-chain", unitId] as const,
  units: ["units"] as const,
};
