// Follows: app/dashboard/admin/financial/_components/types.ts (route-local types, keys, tones; catalogue row 31, pattern 24)
// Shapes of GET /api/v1/admin/sales/title/holds and /holds/:id. The rows carry their own printable `record`; nothing is computed here.

export type MatchKind =
  | "SAME_UNIT"
  | "SAME_COORDINATES"
  | "SAME_PLOT"
  | "SAME_ADDRESS"
  | "SHARED_PRIOR_OWNER"
  | "NO_TITLE_CHAIN"
  | "SELLER_NOT_TITLE_HOLDER"
  | "SAME_UNIT_NUMBER";

export const MATCH_LABEL: Record<string, string> = {
  SAME_UNIT: "Same unit",
  SAME_COORDINATES: "Same coordinates",
  SAME_PLOT: "Same plot",
  SAME_ADDRESS: "Same address",
  SHARED_PRIOR_OWNER: "Shared prior owner",
  NO_TITLE_CHAIN: "No title chain",
  SELLER_NOT_TITLE_HOLDER: "Seller is not the title holder",
  SAME_UNIT_NUMBER: "Same unit number",
};
export const matchLabel = (kind: string) => MATCH_LABEL[kind] ?? kind;

export type PartyBrief = { personId: string | null; name: string | null; identityNumbers: string[] };
export type CounterpartDeal = {
  dealId: string;
  state: string;
  standing?: string;
  buyer: PartyBrief;
  events: { fromState: string | null; toState: string; occurredAt: string }[];
};
export type ChainBrief = {
  titleChainId: string;
  unitId: string;
  unitNumber: string | null;
  plotNumber: string | null;
  parcelNumber: string | null;
  plotDescription: string | null;
  coordinates: { latitude: number; longitude: number; accuracyM: number | null } | null;
  address: string | null;
  owners: { sequence: number; personId: string; name: string | null; identityNumbers: string[]; acquiredOn: string | null; relinquishedOn: string | null }[];
  completenessScore: number;
};
export type HoldMatch = {
  key: string;
  kind: MatchKind;
  /** One sentence from the API: what matched, against which deal or chain. */
  summary: string;
  detail: Record<string, unknown>;
  counterpart: { unitId: string | null; unitNumber: string | null; titleChainId: string | null; deals: CounterpartDeal[] };
};
export type HoldRecord = {
  raisedAt: string;
  thisSale: { dealId: string; state: string; unitId: string; unitNumber: string | null; buyer: PartyBrief; seller: PartyBrief | null; chain: ChainBrief | null };
  matches: HoldMatch[];
  counterparts: { unitId: string | null; unitNumber: string | null; chain: ChainBrief | null; deals: CounterpartDeal[] }[];
};

export type HoldRow = {
  id: string;
  dealId: string;
  unitId: string;
  titleChainId: string | null;
  status: "OPEN" | "RESOLVED";
  matchKinds: string[];
  matches: HoldMatch[];
  record: HoldRecord | null;
  raisedAt: string;
  raisedByUserId: string | null;
  resolution: "CLEARED" | "UPHELD" | null;
  resolutionNote: string | null;
  resolvedOn: string | null;
  resolvedAt: string | null;
};

/** Shown status: an open hold, a cleared one, an upheld one. */
export type HoldState = "OPEN" | "CLEARED" | "UPHELD";
export const holdState = (h: Pick<HoldRow, "status" | "resolution">): HoldState => (h.resolution ?? "OPEN") as HoldState;
export const HOLD_STATE_LABEL: Record<HoldState, string> = { OPEN: "Open", CLEARED: "Cleared", UPHELD: "Upheld" };
/** Tones follow the invoice/payment tones: amber for waiting, green for settled, red for blocked. */
export const HOLD_STATE_TONE: Record<HoldState, string> = {
  OPEN: "bg-amber-100 text-amber-800 ring-1 ring-amber-600/20",
  CLEARED: "bg-emerald-100 text-emerald-700 ring-1 ring-emerald-600/15",
  UPHELD: "bg-red-100 text-red-700 ring-1 ring-red-600/15",
};
export const HOLD_STATE_PILL: Record<HoldState, "warning" | "success" | "danger"> = { OPEN: "warning", CLEARED: "success", UPHELD: "danger" };

export const MIN_RESOLUTION_NOTE = 20;
export const SELF_CLEARANCE_CODE = "HOLD_SELF_CLEARANCE_REFUSED";

export const holdKeys = {
  list: ["double-sale-holds"] as const,
  one: (id: string) => ["double-sale-hold", id] as const,
  print: (id: string) => ["double-sale-hold-print", id] as const,
};
