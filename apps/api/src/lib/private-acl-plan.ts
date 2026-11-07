/**
 * Brief 9 AC (ADR-047(b) F1, R6-H-6): the plan for switching already-uploaded objects to private.
 * Pure: it reads Document rows and returns what the batch script would do to each, and why. The
 * script (scripts/b9-ac-private-acl-batch.ts) is written but NOT run; it defaults to a dry run.
 *
 * Platform (src/lib/**): imports nothing from an area.
 */

export type AclScope =
  /** Title evidence: TITLE_* Documents, and any Document a TitleEvidence row points at. */
  | "title"
  /** Title evidence plus the sales papers (SALES_* Documents: sale agreements, transfer deeds). */
  | "sales"
  /** ADR-047(b)'s batch: every Document except the types that are public by design (logos). */
  | "all-but-public-types";

/** Types that stay public in the "all-but-public-types" scope (ADR-047(b): logos). */
export const PUBLIC_BY_DESIGN_TYPES: readonly string[] = ["LOGO"];

export type AclRow = {
  id: string;
  companyId: string;
  type: string;
  url: string;
  visibility?: string | null;
  unitId?: string | null;
};

export type AclAction =
  | { id: string; action: "make-private"; url: string; rekey: boolean; reason: string }
  | { id: string; action: "skip"; url: string; reason: string };

export type AclPlanOptions = {
  scope: AclScope;
  /** Ids of Documents a TitleEvidence row points at (title evidence attached from elsewhere). */
  evidenceDocumentIds?: ReadonlySet<string>;
  /** The bucket URL prefix this process would act on (`${endpoint}/${bucket}/`). */
  bucketUrlPrefix: string;
  /** Also move the object to a new key with no filename (the old key leaks it). */
  rekey: boolean;
};

export function inScope(row: AclRow, opts: Pick<AclPlanOptions, "scope" | "evidenceDocumentIds">): boolean {
  const isTitle = row.type.startsWith("TITLE_") || !!opts.evidenceDocumentIds?.has(row.id);
  if (opts.scope === "title") return isTitle;
  if (opts.scope === "sales") return isTitle || row.type.startsWith("SALES_");
  return !PUBLIC_BY_DESIGN_TYPES.includes(row.type);
}

/**
 * One action per in-scope row. Skipped, with the reason: rows already private; fallback rows (no
 * object was ever stored); URLs outside the configured bucket (another bucket or environment);
 * and URLs shared with an out-of-scope row, because switching the object would break that row's
 * public link without the row knowing (those need a human decision, listed rather than guessed).
 */
export function planAclChanges(rows: readonly AclRow[], opts: AclPlanOptions): AclAction[] {
  const byUrl = new Map<string, AclRow[]>();
  for (const r of rows) byUrl.set(r.url, [...(byUrl.get(r.url) ?? []), r]);
  const out: AclAction[] = [];
  for (const r of rows) {
    if (!inScope(r, opts)) continue;
    if (r.visibility === "PRIVATE") {
      out.push({ id: r.id, action: "skip", url: r.url, reason: "already private" });
      continue;
    }
    if (r.url.startsWith("fallback://")) {
      out.push({ id: r.id, action: "skip", url: r.url, reason: "fallback row: no object was stored" });
      continue;
    }
    if (!r.url.startsWith(opts.bucketUrlPrefix)) {
      out.push({ id: r.id, action: "skip", url: r.url, reason: "outside the configured bucket" });
      continue;
    }
    const sharers = (byUrl.get(r.url) ?? []).filter((o) => o.id !== r.id);
    if (sharers.some((o) => !inScope(o, opts))) {
      out.push({ id: r.id, action: "skip", url: r.url, reason: `object shared with an out-of-scope Document (${sharers.map((o) => o.id).join(", ")}): decide by hand` });
      continue;
    }
    // A shared object is re-keyed once only; the other rows would keep the old URL.
    const rekey = opts.rekey && sharers.length === 0;
    out.push({
      id: r.id,
      action: "make-private",
      url: r.url,
      rekey,
      reason: opts.rekey && !rekey ? "ACL only: object shared by several in-scope Documents, not re-keyed" : "in scope",
    });
  }
  return out;
}

/** A one-line summary for the dry run. */
export function summarisePlan(actions: readonly AclAction[]) {
  const make = actions.filter((a) => a.action === "make-private");
  return {
    makePrivate: make.length,
    rekey: make.filter((a) => a.action === "make-private" && a.rekey).length,
    skipped: actions.length - make.length,
    skippedByReason: actions.reduce<Record<string, number>>((acc, a) => {
      if (a.action === "skip") acc[a.reason] = (acc[a.reason] ?? 0) + 1;
      return acc;
    }, {}),
  };
}
