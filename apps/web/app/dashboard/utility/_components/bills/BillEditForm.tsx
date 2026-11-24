"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ChevronLeft,
  Gauge,
  Receipt,
  Save,
  User,
} from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { baseInput, Field, inputError, SectionHeader } from "../Field";
import { formatMoney, type UtilityBill } from "../types";

function parseNumericInput(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === "" || trimmed === "-" || trimmed === ".") return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatReadingInput(value: string) {
  if (value === "") return value;
  const parsed = parseNumericInput(value);
  return parsed != null ? String(parsed) : value;
}

function computeLive(
  previousReading: number,
  currentReading: number | null,
  rate: number,
  previousBalance: number,
) {
  const current = currentReading ?? previousReading;
  const unitsUsed = Math.max(0, current - previousReading);
  const usageCost = Math.round(unitsUsed * rate * 100) / 100;
  const totalAmount = Math.round((usageCost + previousBalance) * 100) / 100;
  return { unitsUsed, usageCost, totalAmount };
}

type Props = {
  bill: UtilityBill;
};

export function BillEditForm({ bill }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const isWaste = bill.utilityCompany.type === "WASTE";

  const [previousReading, setPreviousReading] = useState(
    String(bill.previousReading),
  );
  const [currentReading, setCurrentReading] = useState(
    String(bill.currentReading),
  );
  const [fixedAmount, setFixedAmount] = useState(String(bill.usageCost));
  const [previousBalance, setPreviousBalance] = useState(
    String(bill.previousBalance),
  );
  const [readingError, setReadingError] = useState<string | null>(null);

  const previousNum = parseNumericInput(previousReading) ?? 0;
  const currentNum = parseNumericInput(currentReading);
  const balanceNum = parseNumericInput(previousBalance) ?? 0;
  const fixedNum = parseNumericInput(fixedAmount);
  const rate = bill.ratePerUnit;
  const unitLabel = bill.unitLabel;

  const live = useMemo(() => {
    if (isWaste) {
      const usageCost = Math.round((fixedNum ?? 0) * 100) / 100;
      const totalAmount = Math.round((usageCost + balanceNum) * 100) / 100;
      return { unitsUsed: 0, usageCost, totalAmount };
    }
    return computeLive(previousNum, currentNum, rate, balanceNum);
  }, [isWaste, fixedNum, balanceNum, previousNum, currentNum, rate]);

  useEffect(() => {
    setPreviousReading(String(bill.previousReading));
    setCurrentReading(String(bill.currentReading));
    setFixedAmount(String(bill.usageCost));
    setPreviousBalance(String(bill.previousBalance));
  }, [bill]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (isWaste) {
        if (fixedNum == null || fixedNum <= 0) {
          throw new Error("Enter a fixed amount greater than zero");
        }
        const res = await apiFetch(`/api/v1/utility/bills/${bill.id}`, {
          method: "PUT",
          body: JSON.stringify({
            fixedAmount: fixedNum,
            previousBalance: balanceNum,
          }),
        });
        if (!res.success) throw new Error(formatApiError(res.error));
        return res.data;
      }
      if (currentNum == null) throw new Error("Enter a valid current reading");
      if (currentNum < previousNum) {
        throw new Error("Current reading cannot be less than previous reading");
      }
      const res = await apiFetch(`/api/v1/utility/bills/${bill.id}`, {
        method: "PUT",
        body: JSON.stringify({
          previousReading: previousNum,
          currentReading: currentNum,
          previousBalance: balanceNum,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["utility-bill", bill.id] });
      await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
      adminToast({ title: "Bill saved" });
      router.push(`/dashboard/utility/bills/${bill.id}`);
    },
    onError: (err: Error) =>
      adminToast({
        title: "Update failed",
        description: err.message,
        variant: "destructive",
      }),
  });

  const handleSave = () => {
    if (isWaste) {
      if (fixedNum == null || fixedNum <= 0) {
        setReadingError("Enter a fixed amount greater than zero.");
        return;
      }
      setReadingError(null);
      saveMutation.mutate();
      return;
    }
    if (currentNum == null) {
      setReadingError("Enter the current meter reading.");
      return;
    }
    if (currentNum < previousNum) {
      setReadingError(
        "Current reading cannot be less than the previous reading.",
      );
      return;
    }
    setReadingError(null);
    saveMutation.mutate();
  };

  const unit = bill.unit;

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <Link
              href={`/dashboard/utility/bills/${bill.id}`}
              className="flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
              aria-label="Back"
            >
              <ChevronLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-lg font-semibold leading-tight text-slate-900">
                Edit bill #{bill.billNumber}
              </h1>
              <p className="mt-0.5 text-xs text-slate-500">
                {isWaste
                  ? "Update fixed fee and balance"
                  : "Update meter readings and balance"}
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="p-6 md:p-8">
            <SectionHeader
              title="Bill details"
              description="Unit and tenant for this bill"
            />
            <div className="flex items-start gap-4 rounded-xl border border-slate-200 bg-slate-50/50 p-5">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-900 text-white">
                <Receipt className="h-6 w-6" />
              </div>
              <div>
                <p className="font-semibold text-slate-900">
                  {unit
                    ? `${unit.building.name} — ${unit.unitNumber}`
                    : bill.utilityCustomer.houseNo}
                </p>
                <p className="text-sm text-slate-500">
                  Floor {unit?.floorNumber ?? "—"}
                </p>
                <p className="mt-1 flex items-center gap-1 text-sm text-slate-600">
                  <User className="h-3.5 w-3.5" />
                  {bill.utilityCustomer.customerName}
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white">
          <div className="p-6 md:p-8">
            <SectionHeader
              title={isWaste ? "Fixed amount" : "Meter readings"}
              description={
                isWaste
                  ? "Waste bills use a flat fee — no meter readings"
                  : "Update previous and current meter values"
              }
            />

            <div className="space-y-6">
              {isWaste ? (
                <>
                  <Field
                    label="Fixed amount"
                    htmlFor="fixedAmount"
                    required
                    error={readingError ?? undefined}
                  >
                    <Input
                      id="fixedAmount"
                      type="text"
                      inputMode="decimal"
                      value={fixedAmount}
                      onChange={(e) => {
                        setFixedAmount(e.target.value);
                        setReadingError(null);
                      }}
                      onBlur={(e) =>
                        setFixedAmount(formatReadingInput(e.target.value))
                      }
                      className={cn(
                        baseInput,
                        "h-12 tabular-nums",
                        readingError && inputError,
                      )}
                    />
                  </Field>
                </>
              ) : (
                <>
              <div className="flex items-center gap-3 rounded-lg border border-blue-100 bg-blue-50/60 px-4 py-3">
                <Gauge className="h-4 w-4 text-blue-600" />
                <span className="text-sm text-blue-900">
                  Unit: <strong>{unitLabel}</strong> · Rate{" "}
                  {formatMoney(rate)} per {unitLabel}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-5">
                <div className="grid gap-6 md:grid-cols-[1fr_auto_1fr] md:items-end">
                  <Field label="Previous reading (Akhris Hore)" htmlFor="previousReading">
                    <div className="relative">
                      <Input
                        id="previousReading"
                        type="text"
                        inputMode="decimal"
                        value={previousReading}
                        onChange={(e) => setPreviousReading(e.target.value)}
                        onBlur={(e) =>
                          setPreviousReading(formatReadingInput(e.target.value))
                        }
                        className={cn(baseInput, "h-12 pr-14 tabular-nums")}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold uppercase text-slate-400">
                        {unitLabel}
                      </span>
                    </div>
                  </Field>

                  <div className="hidden justify-center pb-4 md:flex">
                    <div className="flex h-10 w-10 items-center justify-center rounded-full border-2 border-slate-200 bg-white">
                      <ArrowRight className="h-4 w-4 text-slate-500" />
                    </div>
                  </div>

                  <Field
                    label="Current reading (Akhris Danbe)"
                    htmlFor="currentReading"
                    required
                    error={readingError ?? undefined}
                  >
                    <div className="relative">
                      <Input
                        id="currentReading"
                        type="text"
                        inputMode="decimal"
                        value={currentReading}
                        onChange={(e) => {
                          setCurrentReading(e.target.value);
                          setReadingError(null);
                        }}
                        onBlur={(e) =>
                          setCurrentReading(formatReadingInput(e.target.value))
                        }
                        className={cn(
                          baseInput,
                          "h-12 pr-14 tabular-nums",
                          readingError && inputError,
                        )}
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold uppercase text-slate-400">
                        {unitLabel}
                      </span>
                    </div>
                  </Field>
                </div>
              </div>
                </>
              )}

              <Field
                label="Previous balance (Rest)"
                htmlFor="previousBalance"
                hint="Outstanding amount carried forward"
              >
                <Input
                  id="previousBalance"
                  type="text"
                  inputMode="decimal"
                  value={previousBalance}
                  onChange={(e) => setPreviousBalance(e.target.value)}
                  onBlur={(e) =>
                    setPreviousBalance(formatReadingInput(e.target.value))
                  }
                  className={cn(baseInput, "tabular-nums")}
                />
              </Field>

              <div className="flex items-center justify-between rounded-lg bg-slate-900 px-5 py-4 text-white">
                <span className="font-semibold">Total amount</span>
                <span className="text-2xl font-bold tabular-nums">
                  {formatMoney(live.totalAmount)}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 px-6 py-4 sm:flex-row sm:items-center sm:justify-end md:px-8">
            <Button type="button" variant="outline" asChild className="border-slate-200">
              <Link href={`/dashboard/utility/bills/${bill.id}`}>Cancel</Link>
            </Button>
            <Button
              type="button"
              className="bg-slate-900 hover:bg-slate-800"
              disabled={saveMutation.isPending}
              onClick={handleSave}
            >
              <Save className="mr-2 h-4 w-4" />
              {/*
                * IT SAID "Save & send" AND IT NEVER SENT (the owner, 17 November 2026, 01:20: "make it
                * true or take the words off the button. Your call which.").
                *
                * Verified before changing it: `BillAutoDeliver` delivers a bill only when the URL
                * carries `?deliver=1`, and that component is THE ONLY FILE IN THE WEB APP that mentions
                * the flag - nothing sets it, here or in the create flow. So the delivery machinery is
                * unreachable and every "Save & send" in this portal saved and stopped.
                *
                * The words come off rather than the behaviour going in, because making it true means
                * sending real messages to a tenant through configured channels, and I cannot watch that
                * happen tonight - no channel is configured and the database is down. A button that
                * claims to send and does not is the same fault as the Delete button he had me remove:
                * a control that cannot work is worse than no control. Sending is still one press away
                * on the bill's own page, where it works and says what it did.
                */}
              {saveMutation.isPending ? "Saving…" : "Save"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
