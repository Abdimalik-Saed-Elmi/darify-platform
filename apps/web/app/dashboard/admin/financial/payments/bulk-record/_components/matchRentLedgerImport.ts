import type {
  AccountRow,
  InvoiceRow,
  PaymentMethodRow,
} from "../../../_components/types";
import type { LedgerRow } from "./parseRentLedgerExcel";

export type LedgerImportSkip = {
  excelRow: number;
  particulars: string;
  apartmentNumber: string;
  yearMonth?: string;
  reason: string;
};

export type LedgerImportMatch = {
  invoice: InvoiceRow;
  excelRow: number;
  particulars: string;
  apartmentNumber: string;
  yearMonth: string;
  /** Total payment amount from Excel (rent + security). */
  excelAmount: number;
  /** Rent share from Excel allocation rules. */
  allocatedRent: number;
  /** Security-deposit share from Excel allocation rules. */
  allocatedDeposit: number;
  exceedsBalance: boolean;
  paymentMethodId: string;
  accountId: string;
  paidAt: string | null;
  bank: string;
};

/** One Excel row after match — used by the import review UI. */
export type LedgerImportReviewItem = {
  excelRow: number;
  particulars: string;
  apartmentNumber: string;
  phone: string;
  bank: string;
  date: string | null;
  yearMonth: string;
  securityAmount: number;
  rentAmount: number;
  excelAmount: number;
  status: "matched" | "unmatched";
  reason?: string;
  /** Payment lines produced for this row (0 when unmatched). */
  lines: LedgerImportMatch[];
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Normalize unit labels for comparison: strip UNIT/APT/APARTMENT prefixes,
 * spaces/punctuation, case, and leading zeros. "UNIT 303", "Unit 303", and
 * "303" all become "303". Letter-prefixed units (e.g. "A204") keep the letter.
 */
export function normalizeUnitKey(raw: string): string {
  let s = raw.toLowerCase().trim();
  s = s.replace(/^(unit|apartment|apt)[\s\-#.:]*/, "");
  s = s.replace(/[^a-z0-9]/g, "");
  // Glued labels: "unit303" / "apt303"
  s = s.replace(/^(unit|apartment|apt)/, "");
  s = s.replace(/^0+/, "");
  return s;
}

/** Exact equality after normalizeUnitKey — never fuzzy across different units. */
export function unitsLikelyMatch(a: string, b: string): boolean {
  const ka = normalizeUnitKey(a);
  const kb = normalizeUnitKey(b);
  return Boolean(ka && kb && ka === kb);
}

export function normalizeNameKey(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function namesLikelyMatch(a: string, b: string): boolean {
  const na = normalizeNameKey(a);
  const nb = normalizeNameKey(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (na.includes(nb) || nb.includes(na)) return true;
  const ta = new Set(na.split(" ").filter((t) => t.length > 1));
  const tb = nb.split(" ").filter((t) => t.length > 1);
  if (tb.length === 0) return false;
  const overlap = tb.filter((t) => ta.has(t)).length;
  return overlap >= Math.min(2, tb.length) && overlap / tb.length >= 0.6;
}

function phonesMatch(a: string, b: string): boolean {
  const da = a.replace(/\D/g, "");
  const db = b.replace(/\D/g, "");
  if (da.length < 7 || db.length < 7) return false;
  return da === db || da.endsWith(db) || db.endsWith(da);
}

/** YYYY-MM keys from a date string using UTC, local, and calendar prefix. */
export function yearMonthKeysFromDate(iso: string): Set<string> {
  const keys = new Set<string>();
  if (!iso) return keys;
  const prefix = String(iso).match(/^(\d{4})-(\d{2})/);
  if (prefix) keys.add(`${prefix[1]}-${prefix[2]}`);

  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return keys;
  keys.add(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`);
  keys.add(`${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`);
  return keys;
}

export function invoiceYearMonth(invoice: InvoiceRow): string {
  const keys = [...yearMonthKeysFromDate(invoice.periodStartDate)];
  return keys[0] ?? "";
}

function monthRangeLocal(yearMonth: string): { start: Date; end: Date } | null {
  const [y, m] = yearMonth.split("-").map(Number);
  if (!y || !m) return null;
  return {
    start: new Date(y, m - 1, 1, 0, 0, 0, 0),
    end: new Date(y, m, 0, 23, 59, 59, 999),
  };
}

function monthRangeUtc(yearMonth: string): { start: Date; end: Date } | null {
  const [y, m] = yearMonth.split("-").map(Number);
  if (!y || !m) return null;
  return {
    start: new Date(Date.UTC(y, m - 1, 1, 0, 0, 0, 0)),
    end: new Date(Date.UTC(y, m, 0, 23, 59, 59, 999)),
  };
}

function rangesOverlap(
  aStart: Date,
  aEnd: Date,
  bStart: Date,
  bEnd: Date,
): boolean {
  return aStart <= bEnd && aEnd >= bStart;
}

/**
 * True when the invoice billing period is for `yearMonth`, or its period
 * overlaps that calendar month (local or UTC).
 */
export function invoiceCoversYearMonth(
  invoice: InvoiceRow,
  yearMonth: string,
): boolean {
  if (yearMonthKeysFromDate(invoice.periodStartDate).has(yearMonth)) {
    return true;
  }

  const start = new Date(invoice.periodStartDate);
  const end = new Date(invoice.periodEndDate);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return false;
  }

  const local = monthRangeLocal(yearMonth);
  if (local && rangesOverlap(start, end, local.start, local.end)) return true;

  const utc = monthRangeUtc(yearMonth);
  if (utc && rangesOverlap(start, end, utc.start, utc.end)) return true;

  return false;
}

function rankInvoiceForMonth(invoice: InvoiceRow, yearMonth: string): number {
  return yearMonthKeysFromDate(invoice.periodStartDate).has(yearMonth) ? 0 : 1;
}

function sortInvoicesForMonth(
  candidates: InvoiceRow[],
  yearMonth: string | null,
): InvoiceRow[] {
  return [...candidates].sort((a, b) => {
    if (yearMonth) {
      const rank =
        rankInvoiceForMonth(a, yearMonth) - rankInvoiceForMonth(b, yearMonth);
      if (rank !== 0) return rank;
    }
    return (
      new Date(a.periodStartDate).getTime() -
        new Date(b.periodStartDate).getTime() ||
      a.invoiceNumber.localeCompare(b.invoiceNumber)
    );
  });
}

/**
 * Match invoices for an Excel row.
 * - When Excel has a Unit value: unit equality (after normalize) is required.
 *   Tenant name / phone may only narrow within that unit — never fall back to
 *   another unit via fuzzy name match.
 * - When Excel Unit is blank: allow tenant name / phone matching only.
 */
function filterByUnitThenTenant(
  pool: InvoiceRow[],
  row: LedgerRow,
): InvoiceRow[] {
  const unitRaw = (row.apartmentNumber ?? "").trim();

  if (unitRaw) {
    let byUnit = pool.filter((inv) =>
      unitsLikelyMatch(inv.unit.unitNumber, unitRaw),
    );

    // Secondary confirmation only inside the same unit.
    if (byUnit.length > 1 && row.particulars) {
      const named = byUnit.filter((inv) =>
        namesLikelyMatch(inv.tenant.displayName ?? "", row.particulars),
      );
      if (named.length > 0) byUnit = named;
    }
    if (byUnit.length > 1 && row.phone) {
      const phoned = byUnit.filter((inv) =>
        phonesMatch(inv.tenant.contactPhone ?? "", row.phone),
      );
      if (phoned.length > 0) byUnit = phoned;
    }

    return byUnit;
  }

  // No Excel unit → name / phone only.
  if (row.particulars) {
    let byName = pool.filter((inv) =>
      namesLikelyMatch(inv.tenant.displayName ?? "", row.particulars),
    );
    if (byName.length > 1 && row.phone) {
      const phoned = byName.filter((inv) =>
        phonesMatch(inv.tenant.contactPhone ?? "", row.phone),
      );
      if (phoned.length > 0) byName = phoned;
    }
    if (byName.length > 0) return byName;
  }

  if (row.phone) {
    const byPhone = pool.filter((inv) =>
      phonesMatch(inv.tenant.contactPhone ?? "", row.phone),
    );
    if (byPhone.length > 0) return byPhone;
  }

  return [];
}

/**
 * Find open invoices for this Excel row.
 * Prefer invoices covering the Excel date month; fall back to other open
 * invoices for the same unit (never another unit via name fuzzy-match).
 * Multiple matches are returned (not skipped).
 */
function findInvoicesForRow(
  invoices: InvoiceRow[],
  row: LedgerRow,
): { invoices: InvoiceRow[]; reason?: string; preferredMonth: string | null } {
  const preferredMonth = row.yearMonth;
  const unitRaw = (row.apartmentNumber ?? "").trim();

  if (preferredMonth) {
    const inMonth = invoices.filter((inv) =>
      invoiceCoversYearMonth(inv, preferredMonth),
    );
    const monthHits = filterByUnitThenTenant(inMonth, row);
    if (monthHits.length > 0) {
      return {
        invoices: sortInvoicesForMonth(monthHits, preferredMonth),
        preferredMonth,
      };
    }
  }

  // Fallback: any open invoice for the same unit (or tenant when unit blank).
  const anyHits = filterByUnitThenTenant(invoices, row);
  if (anyHits.length > 0) {
    return {
      invoices: sortInvoicesForMonth(anyHits, preferredMonth),
      preferredMonth,
    };
  }

  if (unitRaw) {
    const unitKey = normalizeUnitKey(unitRaw);
    const monthHint = preferredMonth ? ` for ${preferredMonth}` : "";
    return {
      invoices: [],
      preferredMonth,
      reason: unitKey
        ? `Unit ${unitRaw} has no open invoice${monthHint}`
        : `No matching unit/tenant${monthHint}`,
    };
  }

  return {
    invoices: [],
    preferredMonth,
    reason: row.particulars
      ? `Tenant “${row.particulars}” has no open invoice${
          preferredMonth ? ` for ${preferredMonth}` : ""
        }`
      : `No unit or tenant match${preferredMonth ? ` for ${preferredMonth}` : ""}`,
  };
}

/**
 * Excel allocation rules:
 * 1. Only rent → all to rent
 * 2. Only security → all to deposit
 * 3. Both → rent + security totals, split accordingly
 */
export function excelAllocation(row: LedgerRow): {
  total: number;
  allocatedRent: number;
  allocatedDeposit: number;
} {
  const rent = round2(Math.max(0, row.rentAmount));
  const deposit = round2(Math.max(0, row.securityAmount));
  return {
    total: round2(rent + deposit),
    allocatedRent: rent,
    allocatedDeposit: deposit,
  };
}

/** Split total / rent / deposit across N matched invoices by open balance. */
function allocateAcrossInvoices(
  matched: InvoiceRow[],
  total: number,
  allocatedRent: number,
  allocatedDeposit: number,
): Array<{ amount: number; allocatedRent: number; allocatedDeposit: number }> {
  if (matched.length === 0) return [];
  if (matched.length === 1) {
    return [{ amount: total, allocatedRent, allocatedDeposit }];
  }

  const balances = matched.map((inv) => Math.max(0, inv.balance));
  const totalBal = balances.reduce((s, b) => s + b, 0);

  const shares: number[] = [];
  if (totalBal <= 1e-9) {
    const each = round2(total / matched.length);
    let used = 0;
    for (let i = 0; i < matched.length; i++) {
      if (i === matched.length - 1) shares.push(round2(total - used));
      else {
        shares.push(each);
        used = round2(used + each);
      }
    }
  } else {
    let used = 0;
    for (let i = 0; i < matched.length; i++) {
      if (i === matched.length - 1) shares.push(round2(total - used));
      else {
        const share = round2((total * balances[i]) / totalBal);
        shares.push(share);
        used = round2(used + share);
      }
    }
  }

  let rentUsed = 0;
  let depositUsed = 0;
  return shares.map((amount, i) => {
    if (i === matched.length - 1) {
      return {
        amount,
        allocatedRent: round2(allocatedRent - rentUsed),
        allocatedDeposit: round2(allocatedDeposit - depositUsed),
      };
    }
    const ratio = total > 1e-9 ? amount / total : 0;
    const rentShare = round2(allocatedRent * ratio);
    const depositShare = round2(amount - rentShare);
    rentUsed = round2(rentUsed + rentShare);
    depositUsed = round2(depositUsed + depositShare);
    return {
      amount,
      allocatedRent: rentShare,
      allocatedDeposit: depositShare,
    };
  });
}

function tokenizeBank(bank: string): string[] {
  return bank
    .split(/[&/,|+]+/)
    .map((t) => t.trim().toLowerCase())
    .filter((t) => t.length >= 2);
}

export function matchPaymentMethodId(
  bank: string,
  methods: PaymentMethodRow[],
): string {
  const tokens = tokenizeBank(bank);
  if (tokens.length === 0) return "";
  const active = methods.filter((m) => m.isActive && m.id);
  for (const token of tokens) {
    const exact = active.filter(
      (m) =>
        m.name.toLowerCase() === token ||
        m.name.toLowerCase().replace(/\s+/g, "") === token.replace(/\s+/g, ""),
    );
    if (exact.length === 1) return exact[0].id;
    const partial = active.filter((m) => {
      const n = m.name.toLowerCase();
      return n.includes(token) || token.includes(n);
    });
    if (partial.length === 1) return partial[0].id;
  }
  return "";
}

export function matchAccountId(bank: string, accounts: AccountRow[]): string {
  const tokens = tokenizeBank(bank);
  if (tokens.length === 0) return "";
  const active = accounts.filter((a) => a.isActive && a.id);
  for (const token of tokens) {
    const hits = active.filter((a) => {
      const hay = `${a.name} ${a.bankName ?? ""} ${a.code ?? ""}`.toLowerCase();
      return hay.includes(token);
    });
    if (hits.length === 1) return hits[0].id;
  }
  return "";
}

export function matchRentLedgerRows(opts: {
  ledgerRows: LedgerRow[];
  invoices: InvoiceRow[];
  methods: PaymentMethodRow[];
  accounts: AccountRow[];
  alreadyAddedIds: Set<string>;
}): {
  matches: LedgerImportMatch[];
  skipped: LedgerImportSkip[];
  review: LedgerImportReviewItem[];
} {
  const matches: LedgerImportMatch[] = [];
  const skipped: LedgerImportSkip[] = [];
  const review: LedgerImportReviewItem[] = [];
  const claimed = new Set(opts.alreadyAddedIds);

  for (const row of opts.ledgerRows) {
    const alloc = excelAllocation(row);
    const yearMonth = row.yearMonth ?? "";
    const baseMeta = {
      excelRow: row.excelRow,
      particulars: row.particulars,
      apartmentNumber: row.apartmentNumber,
      phone: row.phone,
      bank: row.bank,
      date: row.date,
      yearMonth,
      securityAmount: alloc.allocatedDeposit,
      rentAmount: alloc.allocatedRent,
      excelAmount: alloc.total,
    };

    const { invoices: found, reason } = findInvoicesForRow(opts.invoices, row);
    const usable = found.filter((inv) => !claimed.has(inv.id));

    if (usable.length === 0) {
      const skipReason =
        found.length > 0
          ? found
              .map(
                (inv) =>
                  `${inv.invoiceNumber} is already on the payment table`,
              )
              .join("; ")
          : (reason ?? "No matching invoice");
      skipped.push({
        excelRow: row.excelRow,
        particulars: row.particulars,
        apartmentNumber: row.apartmentNumber,
        yearMonth: yearMonth || undefined,
        reason: skipReason,
      });
      review.push({
        ...baseMeta,
        status: "unmatched",
        reason: skipReason,
        lines: [],
      });
      continue;
    }

    const splits = allocateAcrossInvoices(
      usable,
      alloc.total,
      alloc.allocatedRent,
      alloc.allocatedDeposit,
    );
    const methodId = matchPaymentMethodId(row.bank, opts.methods);
    const accountId = matchAccountId(row.bank, opts.accounts);
    const cellLines: LedgerImportMatch[] = [];

    for (let i = 0; i < usable.length; i++) {
      const invoice = usable[i];
      const split = splits[i] ?? {
        amount: 0,
        allocatedRent: 0,
        allocatedDeposit: 0,
      };
      claimed.add(invoice.id);
      const line: LedgerImportMatch = {
        invoice,
        excelRow: row.excelRow,
        particulars: row.particulars,
        apartmentNumber: row.apartmentNumber,
        yearMonth: yearMonth || invoiceYearMonth(invoice),
        excelAmount: split.amount,
        allocatedRent: split.allocatedRent,
        allocatedDeposit: split.allocatedDeposit,
        exceedsBalance: split.amount > invoice.balance + 1e-9,
        paymentMethodId: methodId,
        accountId,
        paidAt: row.date,
        bank: row.bank,
      };
      matches.push(line);
      cellLines.push(line);
    }

    review.push({
      ...baseMeta,
      status: "matched",
      lines: cellLines,
    });
  }

  return { matches, skipped, review };
}
