/**
 * Parse payment Excel sheets in the Security / Rent column format:
 * No. | Date | Particulars | Unit | Security | Rent
 */

export type LedgerRow = {
  excelRow: number;
  date: string | null;
  /** YYYY-MM from Excel date (for invoice month preference). */
  yearMonth: string | null;
  particulars: string;
  bank: string;
  phone: string;
  apartmentNumber: string;
  /** Security / deposit amount from Excel (0 when blank or "-"). */
  securityAmount: number;
  /** Rent amount from Excel (0 when blank or "-"). */
  rentAmount: number;
  /** securityAmount + rentAmount */
  totalAmount: number;
};

export function cellToString(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (v instanceof Date && !Number.isNaN(v.getTime())) {
    // Prefer calendar day (DMY-safe), not UTC ISO which can shift the day.
    return (
      isoFromExcelDateObject(v) ??
      `${v.getFullYear()}-${pad2(v.getMonth() + 1)}-${pad2(v.getDate())}`
    );
  }
  return String(v).trim();
}

/** Parse money; blank, "-", "—", and non-numeric → null. Zero is kept as 0. */
export function parseMoneyCell(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") {
    return Number.isFinite(v) ? v : null;
  }
  const s = cellToString(v)
    .replace(/[$€£,\s]/g, "")
    .replace(/^\((.+)\)$/, "-$1");
  if (!s || s === "-" || s === "—" || s === "–") return null;
  const n = parseFloat(s);
  if (Number.isNaN(n)) return null;
  return n;
}

export function normalizeHeader(h: string): string {
  return h.toLowerCase().replace(/[\s_./:]+/g, " ").trim();
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function yearFromToken(raw: string): number | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 4) return parseInt(digits, 10);
  if (digits.length === 2) {
    const n = parseInt(digits, 10);
    return n >= 0 ? 2000 + n : null;
  }
  return null;
}

function isIdentityHeader(h: string): boolean {
  return /^(no|number|#|sn|s n)$/.test(h);
}

function isDateHeader(h: string): boolean {
  return /^(date|paid date|payment date)$/.test(h) || h === "paid at";
}

function isParticularsHeader(h: string): boolean {
  return /^(particulars|tenant|tenant name|name|customer)$/.test(h);
}

function isBankHeader(h: string): boolean {
  return /^(bank|payment method|method|pay method)$/.test(h);
}

function isPhoneHeader(h: string): boolean {
  return /^(phone|phone number|mobile|tel|contact)$/.test(h);
}

function isUnitHeader(h: string): boolean {
  return (
    /apartment number|unit number|unit no|apt no|apt number/.test(h) ||
    /^(unit|apartment|apt)$/.test(h)
  );
}

function isSecurityHeader(h: string): boolean {
  return (
    /^(security|securi|sec|deposit|security deposit|sec deposit)$/.test(h) ||
    h.startsWith("security")
  );
}

function isRentHeader(h: string): boolean {
  return /^(rent|rental|monthly rent)$/.test(h) || h === "re";
}

function isTotalsLabel(s: string): boolean {
  const t = s.toLowerCase().replace(/[:.]/g, "").trim();
  return t === "total" || t === "totals" || t === "grand total" || t === "sum";
}

/** True calendar YYYY-MM-DD from an Excel serial (days since 1899-12-30). */
function isoFromExcelSerial(serial: number): string | null {
  if (!Number.isFinite(serial) || serial < 1 || serial > 3000000) return null;
  const utc = new Date(Math.round((serial - 25569) * 86400 * 1000));
  if (Number.isNaN(utc.getTime())) return null;
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

/**
 * SheetJS `cellDates: true` often yields a Date a few hours before UTC midnight
 * of the intended day (timezone skew). Prefer the UTC calendar day after a
 * half-day nudge so e.g. 2026-07-28T20:59Z → 2026-07-29.
 */
function isoFromExcelDateObject(v: Date): string | null {
  if (Number.isNaN(v.getTime())) return null;
  const nudged = new Date(v.getTime() + 12 * 60 * 60 * 1000);
  return `${nudged.getUTCFullYear()}-${pad2(nudged.getUTCMonth() + 1)}-${pad2(nudged.getUTCDate())}`;
}

function isValidYmd(y: number, month: number, day: number): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(y, month - 1, day));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

/**
 * YYYY-MM-DD from Excel Date / serial, ISO, or day-month-year text.
 * Slash/dash forms are always DMY (`dd-mm-yyyy` / `dd/mm/yyyy`), never US MDY.
 */
export function parseLedgerDate(v: unknown): string | null {
  if (v instanceof Date) return isoFromExcelDateObject(v);
  if (typeof v === "number") return isoFromExcelSerial(v);

  const s = cellToString(v);
  if (!s) return null;

  // Already ISO (from prior parse / API).
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const y = parseInt(iso[1], 10);
    const month = parseInt(iso[2], 10);
    const day = parseInt(iso[3], 10);
    if (!isValidYmd(y, month, day)) return null;
    return `${iso[1]}-${iso[2]}-${iso[3]}`;
  }

  // Strict day-month-year: 2/9/2026, 02-09-2026, 02/09/26 → 2026-09-02
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const day = parseInt(dmy[1], 10);
    const month = parseInt(dmy[2], 10);
    const y = yearFromToken(dmy[3]);
    if (!y || !isValidYmd(y, month, day)) return null;
    return `${y}-${pad2(month)}-${pad2(day)}`;
  }

  // Excel sometimes formats as "29 Jul 2026" / "29 July 2026"
  const named = s.match(
    /^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{2,4})$/,
  );
  if (named) {
    const months: Record<string, number> = {
      jan: 1,
      january: 1,
      feb: 2,
      february: 2,
      mar: 3,
      march: 3,
      apr: 4,
      april: 4,
      may: 5,
      jun: 6,
      june: 6,
      jul: 7,
      july: 7,
      aug: 8,
      august: 8,
      sep: 9,
      sept: 9,
      september: 9,
      oct: 10,
      october: 10,
      nov: 11,
      november: 11,
      dec: 12,
      december: 12,
    };
    const day = parseInt(named[1], 10);
    const month = months[named[2].toLowerCase()];
    const y = yearFromToken(named[3]);
    if (!month || !y || !isValidYmd(y, month, day)) return null;
    return `${y}-${pad2(month)}-${pad2(day)}`;
  }

  return null;
}

export function yearMonthFromIsoDate(iso: string | null): string | null {
  if (!iso) return null;
  const m = iso.match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : null;
}

/** Display YYYY-MM-DD as dd/mm/yyyy (en-GB short date). */
export function formatLedgerDateDisplay(iso: string | null | undefined): string {
  if (!iso) return "";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

type ColMap = {
  date?: number;
  particulars?: number;
  bank?: number;
  phone?: number;
  unit?: number;
  security?: number;
  rent?: number;
};

function detectColumns(headerRow: string[]): ColMap {
  const map: ColMap = {};
  headerRow.forEach((raw, idx) => {
    const h = normalizeHeader(raw);
    if (!h) return;
    if (map.date === undefined && isDateHeader(h)) map.date = idx;
    else if (map.particulars === undefined && isParticularsHeader(h))
      map.particulars = idx;
    else if (map.bank === undefined && isBankHeader(h)) map.bank = idx;
    else if (map.phone === undefined && isPhoneHeader(h)) map.phone = idx;
    else if (map.unit === undefined && isUnitHeader(h)) map.unit = idx;
    else if (map.security === undefined && isSecurityHeader(h))
      map.security = idx;
    else if (map.rent === undefined && isRentHeader(h)) map.rent = idx;
    else if (isIdentityHeader(h) || h === "status") {
      /* skip */
    }
  });
  return map;
}

function positiveOrZero(n: number | null): number {
  if (n == null || !Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * 100) / 100;
}

export function parseRentLedgerSheet(
  rows: unknown[][],
): { rows: LedgerRow[]; error?: string } {
  if (!rows.length) return { rows: [], error: "The sheet is empty." };

  const headerIdx = rows.findIndex((r) =>
    (r ?? []).some((c) => cellToString(c).length > 0),
  );
  if (headerIdx < 0) return { rows: [], error: "No header row found." };

  const headerRow = (rows[headerIdx] ?? []).map((c) => cellToString(c));
  const col = detectColumns(headerRow);

  if (col.security === undefined && col.rent === undefined) {
    return {
      rows: [],
      error:
        "Need Security and/or Rent amount columns. Expected headers like Date, Particulars, Unit, Security, Rent.",
    };
  }
  if (col.unit === undefined && col.particulars === undefined) {
    return {
      rows: [],
      error:
        "Need a Unit and/or Particulars (tenant) column to match rows.",
    };
  }

  const pick = (cells: unknown[], i: number | undefined) =>
    i === undefined ? "" : cellToString(cells[i]);

  const out: LedgerRow[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const cells = rows[i] ?? [];
    if (!cells.some((c) => cellToString(c))) continue;

    const particulars = pick(cells, col.particulars);
    const apartmentNumber = pick(cells, col.unit);
    if (isTotalsLabel(particulars) || isTotalsLabel(apartmentNumber)) continue;

    // Totals row: amounts only, no unit/tenant
    const hasIdentity = Boolean(particulars || apartmentNumber);
    if (!hasIdentity) continue;

    const securityAmount = positiveOrZero(
      col.security !== undefined ? parseMoneyCell(cells[col.security]) : null,
    );
    const rentAmount = positiveOrZero(
      col.rent !== undefined ? parseMoneyCell(cells[col.rent]) : null,
    );
    const totalAmount =
      Math.round((securityAmount + rentAmount) * 100) / 100;
    if (totalAmount <= 0) continue;

    const date =
      col.date !== undefined ? parseLedgerDate(cells[col.date]) : null;

    out.push({
      excelRow: i + 1,
      date,
      yearMonth: yearMonthFromIsoDate(date),
      particulars,
      bank: pick(cells, col.bank),
      phone: pick(cells, col.phone),
      apartmentNumber,
      securityAmount,
      rentAmount,
      totalAmount,
    });
  }

  if (out.length === 0) {
    return {
      rows: [],
      error:
        "No payment rows found. Fill Security and/or Rent amounts (skip blanks, dashes, and totals).",
    };
  }

  return { rows: out };
}
