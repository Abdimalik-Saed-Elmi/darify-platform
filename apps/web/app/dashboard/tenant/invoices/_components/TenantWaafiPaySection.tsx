"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Smartphone, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { WaafiPayPayDialog } from "@/app/dashboard/_components/WaafiPayPayDialog";
import { formatMoney } from "@/app/dashboard/admin/financial/_components/types";
import { CurrencyIcon } from "@/components/ui/currency-icon";

type Props = {
  invoiceId: string;
  invoiceNumber: string;
  balance: number;
  defaultPhone?: string | null;
  defaultExpanded?: boolean;
  onSuccess?: () => void;
};

export function TenantWaafiPaySection({
  invoiceId,
  invoiceNumber,
  balance,
  defaultPhone,
  defaultExpanded = false,
  onSuccess,
}: Props) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [waafiAmount, setWaafiAmount] = useState("");
  const [waafiPhone, setWaafiPhone] = useState(defaultPhone ?? "");
  const [payOpen, setPayOpen] = useState(false);

  useEffect(() => {
    setWaafiAmount(String(balance));
    setWaafiPhone(defaultPhone ?? "");
  }, [balance, defaultPhone]);

  useEffect(() => {
    if (defaultExpanded) setExpanded(true);
  }, [defaultExpanded]);

  const parsedAmount = Number.parseFloat(waafiAmount);
  const collectAmount =
    Number.isFinite(parsedAmount) && parsedAmount > 0
      ? Math.min(Math.round(parsedAmount * 100) / 100, balance)
      : balance;
  const amountInvalid =
    waafiAmount !== "" &&
    (!Number.isFinite(parsedAmount) || parsedAmount <= 0 || parsedAmount > balance);
  const isPartial = collectAmount > 0 && collectAmount < balance;

  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {!expanded ? (
          <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100">
                <Smartphone className="h-5 w-5 text-teal-700" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Pay with Waafi Pay
                </h2>
                <p className="mt-0.5 text-sm text-slate-600">
                  Pay from your EVC Plus or ZAAD wallet — full or partial amount.
                </p>
              </div>
            </div>
            <Button
              type="button"
              size="lg"
              className="shrink-0 bg-teal-600 shadow-sm hover:bg-teal-700"
              onClick={() => setExpanded(true)}
            >
              <Smartphone className="mr-2 h-4 w-4" />
              Waafi Pay
              <ChevronDown className="ml-2 h-4 w-4 opacity-80" />
            </Button>
          </div>
        ) : (
          <>
            <div className="h-1 bg-linear-to-r from-teal-500 via-emerald-500 to-cyan-500" />
            <div className="p-5">
              <div className="flex items-start justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-teal-100">
                    <Smartphone className="h-5 w-5 text-teal-700" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Pay with Waafi Pay
                    </h2>
                    <p className="mt-0.5 max-w-xl text-sm text-slate-600">
                      Enter the amount and your mobile number. You will receive a
                      prompt on your phone to approve the payment.
                    </p>
                  </div>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0 text-slate-500 hover:text-slate-700"
                  onClick={() => setExpanded(false)}
                  aria-label="Collapse Waafi Pay section"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="mt-5 grid gap-5 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
                <div className="space-y-1.5">
                  <Label htmlFor="tenant-waafi-amount" className="text-sm font-medium text-slate-700">
                    Amount to pay
                  </Label>
                  <div className="relative">
                    <CurrencyIcon className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      id="tenant-waafi-amount"
                      type="number"
                      min="0.01"
                      max={balance}
                      step="0.01"
                      value={waafiAmount}
                      onChange={(e) => setWaafiAmount(e.target.value)}
                      className="pl-9 tabular-nums"
                      placeholder="0.00"
                    />
                  </div>
                  {amountInvalid ? (
                    <p className="text-xs text-red-600">
                      Enter an amount between {formatMoney(0.01)} and {formatMoney(balance)}
                    </p>
                  ) : collectAmount > 0 ? (
                    <p className="text-xs text-teal-700">
                      Paying{" "}
                      <span className="font-semibold">{formatMoney(collectAmount)}</span> of{" "}
                      <span className="font-semibold">{formatMoney(balance)}</span> balance
                      {isPartial && (
                        <>
                          {" "}
                          · Remaining {formatMoney(balance - collectAmount)}
                        </>
                      )}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="tenant-waafi-phone" className="text-sm font-medium text-slate-700">
                    Your mobile number
                  </Label>
                  <Input
                    id="tenant-waafi-phone"
                    type="tel"
                    inputMode="tel"
                    placeholder="61XXXXXXX"
                    value={waafiPhone}
                    onChange={(e) => setWaafiPhone(e.target.value)}
                  />
                  <p className="text-xs text-slate-500">EVC Plus / ZAAD (252 added automatically)</p>
                </div>

                <Button
                  type="button"
                  size="lg"
                  className="h-11 w-full bg-teal-600 shadow-sm hover:bg-teal-700 lg:w-auto"
                  disabled={!waafiPhone.trim() || collectAmount <= 0 || amountInvalid}
                  onClick={() => setPayOpen(true)}
                >
                  <Smartphone className="mr-2 h-4 w-4" />
                  Pay {formatMoney(collectAmount)}
                </Button>
              </div>

              <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl border border-teal-100 bg-teal-50/40 p-3 text-center text-xs sm:text-sm">
                <div>
                  <p className="font-medium uppercase tracking-wide text-teal-700/80">
                    Balance due
                  </p>
                  <p className="mt-0.5 font-bold tabular-nums text-slate-900">
                    {formatMoney(balance)}
                  </p>
                </div>
                <div>
                  <p className="font-medium uppercase tracking-wide text-teal-700/80">
                    Paying
                  </p>
                  <p className="mt-0.5 font-bold tabular-nums text-slate-900">
                    {formatMoney(collectAmount)}
                  </p>
                </div>
                <div>
                  <p className="font-medium uppercase tracking-wide text-teal-700/80">
                    Remaining
                  </p>
                  <p className="mt-0.5 font-bold tabular-nums text-slate-900">
                    {formatMoney(Math.max(0, balance - collectAmount))}
                  </p>
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <WaafiPayPayDialog
        open={payOpen}
        onOpenChange={setPayOpen}
        invoiceId={invoiceId}
        invoiceNumber={invoiceNumber}
        balance={balance}
        amount={collectAmount}
        phone={waafiPhone}
        confirmOnly
        mode="tenant"
        onSuccess={() => {
          setWaafiAmount(String(balance));
          onSuccess?.();
        }}
      />
    </>
  );
}
