"use client";

import Link from "@/lib/portal-link";
import { useRouter } from "@/lib/portal-nav";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { sortByUnit } from "@/lib/unit-order";
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  CreditCard,
  Home,
  Loader2,
  Plus,
  Shield,
  Wallet,
  Zap,
} from "lucide-react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { MonthPicker } from "@/components/ui/month-picker";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateFinancialPaymentCaches } from "@/lib/admin-query-invalidation";
import { formatUnitContext } from "@/lib/format-unit-label";
import { StatCard } from "../../../_components/StatCard";
import { InvoiceDueSummary } from "../../../_components/InvoiceDueSummary";
import type {
  AccountRow,
  InvoiceRow,
  PaymentMethodRow,
} from "../../../_components/types";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import {
  defaultSplitDraft,
  invoiceRemaining,
  splitDraftError,
  splitDraftFromCharges,
  splitDraftPayload,
} from "../../../_components/payment-allocation";
import {
  CHARGE_LABELS,
  CHARGE_TONES,
  CHARGE_TYPES,
  UTILITY_CHARGE_TYPES,
  defaultChargeSplit,
  emptyCharges,
  round2,
  toChargeAmounts,
} from "@/lib/charges";
import { getBulkRecordColumns } from "./Columns";
import { DateField } from "./DateField";
import { ImportRentLedgerButton } from "./ImportRentLedgerButton";
import type { LedgerImportMatch } from "./matchRentLedgerImport";
import {
  defaultDraftForInvoice,
  isOpenInvoice,
  nowLocalDate,
  paymentPeriodFromInvoice,
  type BulkPaymentHeaderDefaults,
  type BulkPaymentRowDraft,
  type BulkRecordResult,
} from "./types";
import { CurrencyIcon } from "@/components/ui/currency-icon";

const FETCH_PAGE_SIZE = 100;
/** Stable empty defaults — inline `= []` creates a new array each render and can loop useEffects. */
const EMPTY_INVOICES: InvoiceRow[] = [];
const EMPTY_ACCOUNTS: AccountRow[] = [];
const EMPTY_METHODS: PaymentMethodRow[] = [];
const EMPTY_BUILDINGS: Array<{ id: string; name: string }> = [];

export function BulkRecordPayment() {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [buildingId, setBuildingId] = useState("_all");
  const [rowOrder, setRowOrder] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Map<string, BulkPaymentRowDraft>>(
    () => new Map(),
  );
  const [header, setHeader] = useState<BulkPaymentHeaderDefaults>(() => ({
    paymentMethodId: "",
    accountId: "",
    paidAt: nowLocalDate(),
    paymentMonth: new Date().toISOString().slice(0, 7),
  }));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [invoiceSearch, setInvoiceSearch] = useState("");
  const invoiceListRef = useRef<HTMLDivElement>(null);
  /** Keep column defs stable while drafts update (prevents amount input remount/focus loss). */
  const draftsRef = useRef(drafts);
  draftsRef.current = drafts;

  const { data: buildingsData } = useQuery({
    queryKey: ["branches"],
    queryFn: async () => {
      const res = await apiFetch<Array<{ id: string; name: string }>>(
        "/api/v1/admin/branches",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });
  const buildings = buildingsData ?? EMPTY_BUILDINGS;

  const { data: accountsData } = useQuery({
    queryKey: ["financial-accounts"],
    queryFn: async () => {
      const res = await apiFetch<AccountRow[]>(
        "/api/v1/admin/financial/accounts",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });
  const accounts = accountsData ?? EMPTY_ACCOUNTS;

  const { data: methodsData } = useQuery({
    queryKey: ["financial-payment-methods"],
    queryFn: async () => {
      const res = await apiFetch<PaymentMethodRow[]>(
        "/api/v1/admin/financial/payment-methods",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });
  const methods = methodsData ?? EMPTY_METHODS;

  const {
    data: openInvoicesData,
    isLoading,
    error,
    isFetching,
  } = useQuery({
    queryKey: ["financial-invoices", "bulk-record-open", buildingId],
    queryFn: async () => {
      const params = new URLSearchParams();
      params.set("page", "1");
      params.set("limit", String(FETCH_PAGE_SIZE));
      params.set("tab", "active");
      if (buildingId !== "_all") params.set("buildingId", buildingId);

      const first = await apiFetch<InvoiceRow[]>(
        `/api/v1/admin/financial/invoices?${params}`,
      );
      if (!first.success) throw new Error(formatApiError(first.error));

      const rows = [...(first.data || [])];
      const totalPages = first.pagination?.totalPages ?? 1;

      if (totalPages > 1) {
        const extra = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, i) => {
            const pageParams = new URLSearchParams(params);
            pageParams.set("page", String(i + 2));
            return apiFetch<InvoiceRow[]>(
              `/api/v1/admin/financial/invoices?${pageParams}`,
            );
          }),
        );
        for (const page of extra) {
          if (!page.success) throw new Error(formatApiError(page.error));
          rows.push(...(page.data || []));
        }
      }

      return sortByUnit(
        rows.filter((inv) => isOpenInvoice(inv) && inv.balance > 0),
        (inv) => inv.unit?.building?.name,
        (inv) => inv.unit?.unitNumber,
      );
    },
  });
  const openInvoices = openInvoicesData ?? EMPTY_INVOICES;

  const openInvoiceMap = useMemo(() => {
    const map = new Map<string, InvoiceRow>();
    for (const inv of openInvoices) map.set(inv.id, inv);
    return map;
  }, [openInvoices]);

  /** Fingerprint so draft sync only runs when the open set actually changes. */
  const openInvoiceKey = useMemo(
    () => openInvoices.map((inv) => `${inv.id}:${inv.balance}`).join("|"),
    [openInvoices],
  );

  useEffect(() => {
    setDrafts((prev) => {
      const next = new Map<string, BulkPaymentRowDraft>();
      let changed = false;

      for (const [id, draft] of prev) {
        const inv = openInvoiceMap.get(id);
        if (!inv) {
          changed = true;
          continue;
        }
        const amount =
          draft.amount === String(inv.balance) || draft.amount === ""
            ? String(inv.balance)
            : draft.amount;
        if (amount !== draft.amount) {
          const parsed = parseFloat(amount);
          next.set(id, {
            ...draft,
            amount,
            split: defaultSplitDraft(inv, Number.isNaN(parsed) ? 0 : parsed),
          });
          changed = true;
        } else {
          next.set(id, draft);
        }
      }

      if (next.size !== prev.size) changed = true;
      return changed ? next : prev;
    });

    setRowOrder((prev) => {
      const next = prev.filter((id) => openInvoiceMap.has(id));
      if (
        next.length === prev.length &&
        next.every((id, i) => id === prev[i])
      ) {
        return prev;
      }
      return next;
    });
    // openInvoiceMap derived from openInvoiceKey; fingerprint drives sync
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openInvoiceKey]);

  const paymentRows = useMemo(() => {
    return sortByUnit(
      rowOrder
        .map((id) => openInvoiceMap.get(id))
        .filter((inv): inv is InvoiceRow => !!inv),
      (inv) => inv.unit?.building?.name,
      (inv) => inv.unit?.unitNumber,
    );
  }, [rowOrder, openInvoiceMap]);

  const availableToAdd = useMemo(() => {
    const added = new Set(rowOrder);
    return openInvoices.filter((inv) => !added.has(inv.id));
  }, [openInvoices, rowOrder]);

  const selectedTotal = useMemo(() => {
    let total = 0;
    for (const inv of paymentRows) {
      const amount = parseFloat(drafts.get(inv.id)?.amount ?? "");
      if (!Number.isNaN(amount) && amount > 0) total += amount;
    }
    return total;
  }, [paymentRows, drafts]);

  const selectedSplit = useMemo(() => {
    const byCharge = emptyCharges();
    for (const inv of paymentRows) {
      const d = drafts.get(inv.id);
      if (!d) continue;
      const amount = parseFloat(d.amount);
      if (Number.isNaN(amount) || amount <= 0) continue;
      const p = splitDraftPayload(inv, amount, d.split);
      byCharge.RENT += Math.max(0, p.allocatedRent || 0);
      byCharge.SECURITY_DEPOSIT += Math.max(0, p.allocatedDeposit || 0);
      byCharge.WATER += Math.max(0, p.allocatedWater || 0);
      byCharge.ELECTRICITY += Math.max(0, p.allocatedElectricity || 0);
      byCharge.WASTE += Math.max(0, p.allocatedWaste || 0);
    }
    const clean = toChargeAmounts(byCharge) ?? emptyCharges();
    return {
      byCharge: clean,
      rent: clean.RENT,
      deposit: clean.SECURITY_DEPOSIT,
      utilities: round2(UTILITY_CHARGE_TYPES.reduce((s, t) => s + clean[t], 0)),
    };
  }, [paymentRows, drafts]);

  useEffect(() => {
    if (!addOpen) setInvoiceSearch("");
  }, [addOpen]);

  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const el = invoiceListRef.current;
      if (el) el.scrollTop = 0;
    });
    return () => cancelAnimationFrame(id);
  }, [invoiceSearch]);

  const patchDraft = useCallback(
    (invoiceId: string, patch: Partial<BulkPaymentRowDraft>) => {
      setDrafts((prev) => {
        const next = new Map(prev);
        const existing = next.get(invoiceId);
        if (!existing) return prev;
        next.set(invoiceId, { ...existing, ...patch });
        return next;
      });
    },
    [],
  );

  const addPaymentRow = useCallback(
    (invoiceId: string) => {
      const inv = openInvoiceMap.get(invoiceId);
      if (!inv) return;
      setRowOrder((prev) => {
        if (prev.includes(invoiceId)) return prev;
        return [...prev, invoiceId];
      });
      setDrafts((prev) => {
        if (prev.has(invoiceId)) return prev;
        const next = new Map(prev);
        next.set(invoiceId, defaultDraftForInvoice(inv, header));
        return next;
      });
    },
    [openInvoiceMap, header],
  );

  const removeRow = useCallback((invoiceId: string) => {
    setRowOrder((prev) => prev.filter((id) => id !== invoiceId));
    setDrafts((prev) => {
      if (!prev.has(invoiceId)) return prev;
      const next = new Map(prev);
      next.delete(invoiceId);
      return next;
    });
  }, []);

  const applyLedgerMatches = useCallback(
    (matches: LedgerImportMatch[]) => {
      if (matches.length === 0) return;
      setRowOrder((prev) => {
        const existing = new Set(prev);
        const additions = matches
          .map((m) => m.invoice.id)
          .filter((id) => !existing.has(id));
        return additions.length ? [...prev, ...additions] : prev;
      });
      setDrafts((prev) => {
        const next = new Map(prev);
        for (const m of matches) {
          if (next.has(m.invoice.id)) continue;
          const draft = defaultDraftForInvoice(
            m.invoice,
            {
              paymentMethodId: m.paymentMethodId || header.paymentMethodId,
              accountId: m.accountId || header.accountId,
              paidAt: m.paidAt || header.paidAt,
              paymentMonth: m.yearMonth || header.paymentMonth,
            },
            m.excelAmount,
          );
          // Prefer the Excel Security column for the deposit; the Rent column
          // settles rent first, then any Utility Charges (overpayment stays rent).
          if (m.allocatedRent > 0 || m.excelAmount > 0) {
            const nonDeposit = defaultChargeSplit(m.allocatedRent, {
              ...invoiceRemaining(m.invoice),
              SECURITY_DEPOSIT: 0,
            });
            next.set(m.invoice.id, {
              ...draft,
              split: splitDraftFromCharges(
                { ...nonDeposit, SECURITY_DEPOSIT: round2(m.allocatedDeposit) },
                m.excelAmount,
              ),
            });
          } else {
            next.set(m.invoice.id, draft);
          }
        }
        return next;
      });
    },
    [header],
  );

  const addAllAvailable = () => {
    if (availableToAdd.length === 0) return;
    setRowOrder((prev) => {
      const existing = new Set(prev);
      const additions = availableToAdd
        .map((i) => i.id)
        .filter((id) => !existing.has(id));
      return additions.length ? [...prev, ...additions] : prev;
    });
    setDrafts((prev) => {
      const next = new Map(prev);
      let changed = false;
      for (const inv of availableToAdd) {
        if (next.has(inv.id)) continue;
        next.set(inv.id, defaultDraftForInvoice(inv, header));
        changed = true;
      }
      return changed ? next : prev;
    });
    setAddOpen(false);
  };

  const applyHeaderToRows = () => {
    if (
      !header.paymentMethodId &&
      !header.accountId &&
      !header.paidAt &&
      !header.paymentMonth
    ) {
      adminToast({
        title: "Set defaults first",
        description: "Choose a method, account, month, or paid date to apply.",
        variant: "destructive",
      });
      return;
    }
    if (rowOrder.length === 0) {
      adminToast({
        title: "No payment lines",
        description: "Add payments first, then apply defaults.",
        variant: "destructive",
      });
      return;
    }
    setDrafts((prev) => {
      const next = new Map(prev);
      for (const id of rowOrder) {
        const draft = next.get(id);
        if (!draft) continue;
        next.set(id, {
          ...draft,
          ...(header.paymentMethodId
            ? { paymentMethodId: header.paymentMethodId }
            : {}),
          ...(header.accountId ? { accountId: header.accountId } : {}),
          ...(header.paidAt ? { paidAt: header.paidAt } : {}),
          ...(header.paymentMonth
            ? { paymentMonth: header.paymentMonth }
            : {}),
        });
      }
      return next;
    });
    adminToast({ title: "Defaults applied to payment lines" });
  };

  const clientValidationError = useMemo(() => {
    if (paymentRows.length === 0) return "Add at least one payment";
    for (const inv of paymentRows) {
      const d = drafts.get(inv.id)!;
      const amount = parseFloat(d.amount);
      if (Number.isNaN(amount) || amount <= 0) {
        return `${inv.invoiceNumber}: amount must be greater than 0`;
      }
      if (amount > inv.balance + 1e-9) {
        return `${inv.invoiceNumber}: amount exceeds balance due`;
      }
      const allocErr = splitDraftError(inv, amount, d.split);
      if (allocErr) return `${inv.invoiceNumber}: ${allocErr}`;
      if (!d.paymentMethodId) {
        return `${inv.invoiceNumber}: payment method required`;
      }
      if (!d.accountId) {
        return `${inv.invoiceNumber}: account required`;
      }
      if (!d.paidAt || !/^\d{4}-\d{2}-\d{2}$/.test(d.paidAt)) {
        return `${inv.invoiceNumber}: valid paid date required`;
      }
      if (!d.paymentMonth) {
        return `${inv.invoiceNumber}: payment month required`;
      }
    }
    return null;
  }, [paymentRows, drafts]);

  const recordMutation = useMutation({
    mutationFn: async () => {
      if (clientValidationError) throw new Error(clientValidationError);

      const payments = paymentRows.map((inv) => {
        const d = drafts.get(inv.id)!;
        const amount = parseFloat(d.amount);
        return {
          invoiceId: inv.id,
          tenantId: inv.tenant.id,
          unitId: inv.unit.id,
          leaseId: inv.lease?.id || undefined,
          amount,
          billedAmount: inv.totalAmount,
          ...splitDraftPayload(inv, amount, d.split),
          paymentMethodId: d.paymentMethodId,
          accountId: d.accountId,
          discountType: d.discountType,
          discountValue:
            d.discountType !== "NONE" && d.discountValue
              ? parseFloat(d.discountValue)
              : undefined,
          paymentMonth: d.paymentMonth,
          paidAt: new Date(d.paidAt).toISOString(),
          paymentPeriod: paymentPeriodFromInvoice(inv),
          notes: d.notes.trim() || undefined,
        };
      });

      const res = await apiFetch<BulkRecordResult>(
        "/api/v1/admin/financial/payments/bulk",
        {
          method: "POST",
          body: JSON.stringify({ payments }),
        },
      );

      if (res.data && res.data.createdCount > 0) {
        return res.data;
      }

      if (!res.success) {
        const failures = res.data?.failures;
        if (failures?.length) {
          throw new Error(
            failures
              .slice(0, 3)
              .map((f) => f.error)
              .join("; ") +
              (failures.length > 3 ? ` (+${failures.length - 3} more)` : ""),
          );
        }
        throw new Error(formatApiError(res.error) || "Bulk record failed");
      }
      return res.data!;
    },
    onSuccess: async (result) => {
      setConfirmOpen(false);
      adminToast({
        title: `${result.createdCount} payment${result.createdCount === 1 ? "" : "s"} recorded`,
        description:
          result.failedCount > 0
            ? `${result.failedCount} row${result.failedCount === 1 ? "" : "s"} failed`
            : undefined,
      });
      await invalidateFinancialPaymentCaches(queryClient);
      const successIds = new Set(result.successes.map((s) => s.invoiceId));
      setRowOrder((prev) => prev.filter((id) => !successIds.has(id)));
      setDrafts((prev) => {
        const next = new Map(prev);
        for (const id of successIds) next.delete(id);
        return next;
      });
      if (result.failedCount === 0) {
        router.push("/dashboard/admin/financial/payments");
      }
    },
    onError: (e) =>
      adminToast({
        title: "Bulk record failed",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  const getDraft = useCallback(
    (invoiceId: string) => draftsRef.current.get(invoiceId),
    [],
  );

  const columns = useMemo(
    () =>
      getBulkRecordColumns({
        getDraft,
        methods,
        accounts,
        onPatchDraft: patchDraft,
        onRemoveRow: removeRow,
      }),
    [getDraft, methods, accounts, patchDraft, removeRow],
  );

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-red-200 bg-red-50 px-6 py-12 text-center">
        <AlertTriangle className="mb-3 h-10 w-10 text-red-500" />
        <h3 className="text-sm font-semibold text-red-900">Load failed</h3>
        <p className="mt-1 text-sm text-red-700">
          {(error as Error).message}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Hero — compact chrome + dense defaults toolbar */}
      <div className="relative overflow-hidden rounded-xl border border-slate-200/80 bg-linear-to-br from-slate-900 via-slate-800 to-emerald-950 px-4 py-4 text-white shadow-lg md:px-5 md:py-5">
        <div className="pointer-events-none absolute -right-12 -top-12 h-48 w-48 rounded-full bg-emerald-500/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-8 h-40 w-40 rounded-full bg-indigo-500/10 blur-3xl" />

        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 max-w-xl">
            <Link
              href="/dashboard/admin/financial/payments"
              className="mb-2 inline-flex items-center gap-1 text-xs text-slate-300 transition-colors hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to payments
            </Link>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 backdrop-blur">
                <Wallet className="h-4 w-4 text-emerald-300" />
              </div>
              <h1 className="text-lg font-semibold tracking-tight md:text-xl">
                Bulk Record Payment
              </h1>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-300 md:text-sm">
              Set defaults, import a rent ledger Excel, or add open invoices,
              then record receipts in one submit. Each payment settles the
              security deposit, then rent, water, electricity and waste —
              edit any part.
            </p>
          </div>

          <div className="relative w-full shrink-0 rounded-lg border border-white/10 bg-white/5 p-2 backdrop-blur sm:p-2.5 lg:max-w-xl lg:min-w-[20rem]">
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <CreditCard className="h-3.5 w-3.5" />
                Defaults
              </div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 shrink-0 bg-white/10 px-2.5 text-xs text-white hover:bg-white/20"
                disabled={paymentRows.length === 0}
                onClick={applyHeaderToRows}
              >
                Apply{paymentRows.length > 0 ? ` (${paymentRows.length})` : ""}
              </Button>
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {/* Method + Account — one group */}
              <div className="rounded-md border border-emerald-400/20 bg-emerald-950/30 p-1.5 shadow-inner shadow-black/20">
                <p className="mb-1 px-0.5 text-[9px] font-semibold uppercase tracking-wider text-emerald-400/80">
                  Method · Cash &amp; Bank
                </p>
                <div className="grid grid-cols-2 gap-1">
                  <Select
                    value={header.paymentMethodId || undefined}
                    onValueChange={(v) =>
                      setHeader((h) => ({ ...h, paymentMethodId: v }))
                    }
                  >
                    <SelectTrigger
                      aria-label="Payment method"
                      className="h-8 border-white/15 bg-white/10 text-xs text-white [&>svg]:text-slate-300"
                    >
                      <SelectValue placeholder="Method" />
                    </SelectTrigger>
                    <SelectContent>
                      {methods
                        .filter((m) => m.isActive && m.id)
                        .map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={header.accountId || undefined}
                    onValueChange={(v) =>
                      setHeader((h) => ({ ...h, accountId: v }))
                    }
                  >
                    <SelectTrigger
                      aria-label="Cash & Bank Account"
                      className="h-8 border-white/15 bg-white/10 text-xs text-white [&>svg]:text-slate-300"
                    >
                      <SelectValue placeholder="Cash & Bank" />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts
                        .filter((a) => a.isActive && a.id)
                        .map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name}
                            {a.bankName ? ` · ${a.bankName}` : ""}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {/* Paid date + Month — one group */}
              <div className="rounded-md border border-sky-400/20 bg-sky-950/30 p-1.5 shadow-inner shadow-black/20">
                <p className="mb-1 px-0.5 text-[9px] font-semibold uppercase tracking-wider text-sky-400/80">
                  Paid date · Month
                </p>
                <div className="grid grid-cols-2 gap-1">
                  <DateField
                    id="bulk-paid-date"
                    variant="dark"
                    value={header.paidAt}
                    onChange={(v) => setHeader((h) => ({ ...h, paidAt: v }))}
                    className="[&_input]:h-8 [&_input]:text-xs [&_button]:h-8 [&_button]:w-8"
                  />
                  <MonthPicker
                    aria-label="Payment month"
                    value={header.paymentMonth ?? ""}
                    onChange={(m) =>
                      setHeader((h) => ({
                        ...h,
                        paymentMonth: m,
                      }))
                    }
                    placeholder="Month"
                    // Backlog 11: "November 2026" was clipped by 5px here, so the year could not
                    // be read. 6px comes back from this one control's own padding and gap; the
                    // dense bar is unchanged otherwise.
                    className="h-8 gap-0.5 border-white/15 bg-white/10 px-1 text-xs text-white hover:bg-white/15 hover:text-white [&_svg]:text-sky-300/80"
                  />
                </div>
              </div>
            </div>
            <p className="mt-1.5 text-[10px] leading-snug text-slate-500">
              Applied when adding a line · use Apply for existing lines
            </p>
          </div>
        </div>
      </div>

      {/* Stats — selected payment lines only */}
      <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <StatCard
          label="Payment lines"
          value={paymentRows.length}
          sub={
            isFetching && !isLoading
              ? "Refreshing…"
              : `${availableToAdd.length} open available`
          }
          icon={CheckCircle2}
          iconClass="bg-emerald-50 [&_svg]:text-emerald-700"
        />
        <StatCard
          label="Rent"
          value={formatMoney(selectedSplit.rent)}
          sub="Of selected lines"
          icon={Home}
          iconClass="bg-blue-50 [&_svg]:text-blue-700"
        />
        <StatCard
          label="Security deposit"
          value={formatMoney(selectedSplit.deposit)}
          sub={
            selectedSplit.utilities > 0
              ? `Services ${formatMoney(selectedSplit.utilities)} also selected`
              : "Of selected lines"
          }
          icon={Shield}
          iconClass="bg-rose-50 [&_svg]:text-rose-600"
        />
        <StatCard
          label="Total to record"
          value={formatMoney(selectedTotal)}
          sub="Amount to collect"
          icon={CurrencyIcon}
          iconClass="bg-indigo-50 [&_svg]:text-indigo-600"
        />
      </div>

      {/* Table card */}
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900">
              Payment lines
            </h2>
            <p className="text-xs text-slate-500">
              {isFetching && !isLoading ? (
                <span className="inline-flex items-center gap-1.5">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  Refreshing open invoices…
                </span>
              ) : (
                <>
                  {paymentRows.length} line
                  {paymentRows.length !== 1 ? "s" : ""} ·{" "}
                  {availableToAdd.length} open invoice
                  {availableToAdd.length !== 1 ? "s" : ""} available
                </>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select value={buildingId} onValueChange={setBuildingId}>
              <SelectTrigger className="h-8 w-44 bg-slate-50 text-xs">
                <Building2 className="mr-1.5 size-3.5 text-slate-500" />
                <SelectValue placeholder="Building" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">All buildings</SelectItem>
                {buildings
                  .filter((b) => b.id && b.id !== "_all")
                  .map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
            <ImportRentLedgerButton
              invoices={openInvoices}
              methods={methods}
              accounts={accounts}
              alreadyAddedIds={new Set(rowOrder)}
              disabled={isLoading}
              onApply={applyLedgerMatches}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1.5 text-xs"
              disabled={isLoading || availableToAdd.length === 0}
              onClick={() => setAddOpen(true)}
            >
              <Plus className="h-3.5 w-3.5" />
              Add payment
            </Button>
            <Button
              disabled={
                !!clientValidationError ||
                recordMutation.isPending ||
                paymentRows.length === 0
              }
              onClick={() => setConfirmOpen(true)}
              className="h-8 bg-linear-to-r from-emerald-600 to-emerald-700 text-xs shadow-md hover:from-emerald-500 hover:to-emerald-600"
            >
              {recordMutation.isPending ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="mr-1.5 h-3.5 w-3.5" />
              )}
              Record {paymentRows.length > 0 ? `(${paymentRows.length})` : ""}
            </Button>
          </div>
        </div>

        {isLoading ? (
          <div className="mt-4">
            <DataTableSkeleton />
          </div>
        ) : paymentRows.length === 0 ? (
          <div className="mt-6 flex flex-col items-center justify-center py-10 text-center">
            <CreditCard className="mb-2.5 h-10 w-10 text-slate-300" />
            <p className="text-sm font-medium text-slate-700">
              No payment lines yet
            </p>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              {openInvoices.length === 0
                ? "There are no open invoices with a balance due for this filter."
                : "Import an Excel payment sheet (Unit, Security, Rent), or click Add payment to pick open invoices."}
            </p>
            {openInvoices.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <ImportRentLedgerButton
                  invoices={openInvoices}
                  methods={methods}
                  accounts={accounts}
                  alreadyAddedIds={new Set(rowOrder)}
                  disabled={isLoading}
                  onApply={applyLedgerMatches}
                />
                {availableToAdd.length > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => setAddOpen(true)}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add payment
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-3">
            <DataTable
              columns={columns}
              data={paymentRows}
              hideToolbar
              variant="clean"
              getRowId={(row) => row.id}
              paginationResetKey={rowOrder.join(",")}
            />
          </div>
        )}

        {paymentRows.length > 0 && (
          <div className="mt-3 overflow-hidden rounded-lg border border-slate-200">
            <div className="grid grid-cols-2 divide-x divide-y divide-slate-100 sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
              {CHARGE_TYPES.map((t) => (
                <div
                  key={t}
                  className={cn(
                    "px-3 py-2",
                    selectedSplit.byCharge[t] > 0 ? CHARGE_TONES[t].bg : "bg-white",
                  )}
                >
                  <p
                    className={cn(
                      "text-[10px] font-semibold uppercase tracking-wide",
                      selectedSplit.byCharge[t] > 0 ? CHARGE_TONES[t].text : "text-slate-400",
                    )}
                  >
                    {CHARGE_LABELS[t]}
                  </p>
                  <p
                    className={cn(
                      "text-sm font-semibold tabular-nums",
                      selectedSplit.byCharge[t] > 0 ? "text-slate-900" : "text-slate-300",
                    )}
                  >
                    {formatMoney(selectedSplit.byCharge[t])}
                  </p>
                </div>
              ))}
              <div className="bg-slate-900 px-3 py-2 text-white">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Total · {paymentRows.length} payment{paymentRows.length !== 1 ? "s" : ""}
                </p>
                <p className="text-sm font-semibold tabular-nums">
                  {formatMoney(selectedTotal)}
                </p>
              </div>
            </div>
            <div
              className={cn(
                "border-t px-3 py-1.5 text-[11px]",
                clientValidationError
                  ? "border-amber-100 bg-amber-50 text-amber-800"
                  : "border-emerald-100 bg-emerald-50 text-emerald-700",
              )}
            >
              {clientValidationError ?? "Ready to record — every payment's parts add up to its amount."}
            </div>
          </div>
        )}
      </div>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-xl">
          <DialogHeader className="border-b border-slate-100 px-4 py-3">
            <DialogTitle className="text-base">Add payment</DialogTitle>
            <DialogDescription className="text-xs">
              Choose an open invoice to add as a payment line. Defaults from
              the header are applied automatically.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-1.5">
            <p className="text-xs text-slate-500">
              {availableToAdd.length} available
            </p>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 text-xs"
              disabled={availableToAdd.length === 0}
              onClick={addAllAvailable}
            >
              Add all available
            </Button>
          </div>
          <Command className="rounded-none border-0 shadow-none">
            <CommandInput
              placeholder="Search tenant, unit, invoice…"
              value={invoiceSearch}
              onValueChange={setInvoiceSearch}
            />
            <CommandList ref={invoiceListRef} className="max-h-72">
              <CommandEmpty>No matching open invoices.</CommandEmpty>
              <CommandGroup>
                {availableToAdd.map((inv) => (
                  <CommandItem
                    key={inv.id}
                    value={`${inv.invoiceNumber} ${inv.tenant.displayName ?? ""} ${inv.unit.unitNumber} ${inv.unit.building.name}`}
                    onSelect={() => {
                      addPaymentRow(inv.id);
                      setAddOpen(false);
                    }}
                    className="flex cursor-pointer flex-col items-start gap-1 py-2.5"
                  >
                    <div className="flex w-full items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="font-medium text-slate-900">
                          {inv.tenant.displayName || "Unknown tenant"}
                        </span>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {inv.invoiceNumber} ·{" "}
                          {formatUnitContext(
                            inv.unit.building.name,
                            inv.unit.unitNumber,
                          )}
                        </p>
                      </div>
                      <InvoiceDueSummary
                        invoice={inv}
                        compact
                        emphasizeDue
                        align="right"
                        className="shrink-0"
                      />
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Record selected payments?"
        description={
          <>
            You are about to record{" "}
            <span className="font-semibold">{paymentRows.length}</span> payment
            {paymentRows.length === 1 ? "" : "s"} totaling{" "}
            <span className="font-semibold">{formatMoney(selectedTotal)}</span>.
            Cash &amp; Bank balances and invoice statuses will update immediately.
          </>
        }
        confirmLabel={`Record ${paymentRows.length} payment${paymentRows.length === 1 ? "" : "s"}`}
        loading={recordMutation.isPending}
        preventAutoClose
        onConfirm={() => recordMutation.mutate()}
      />
    </div>
  );
}
