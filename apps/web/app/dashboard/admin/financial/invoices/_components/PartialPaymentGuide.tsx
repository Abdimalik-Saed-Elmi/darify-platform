"use client";

import React, { useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  HelpCircle,
  Layers,
  ReceiptText,
  Wallet,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { formatMoney as formatCompanyMoney } from "@/lib/money";
import { CircleCurrencyIcon } from "@/components/ui/currency-icon";

const STEPS = [
  {
    num: 1,
    icon: ReceiptText,
    title: "Invoice Created",
    desc: "An invoice carries rent and optionally a security deposit and Utility Charges (water, electricity, waste). The full amount is marked as outstanding.",
    accent: "text-blue-600 bg-blue-50",
  },
  {
    num: 2,
    icon: Wallet,
    title: "Tenant Pays Less Than Full Amount",
    desc: "When a payment is less than the total, the invoice becomes Partially Paid. The remaining balance stays outstanding.",
    accent: "text-amber-600 bg-amber-50",
  },
  {
    num: 3,
    icon: Layers,
    title: "Payment Allocation (Deposit → Rent → Utilities)",
    desc: "By default, each payment covers the security deposit first, then rent, then water, electricity and waste. Any overpayment goes to rent. You can adjust the split per charge when recording a payment.",
    accent: "text-violet-600 bg-violet-50",
  },
  {
    num: 4,
    icon: ArrowRight,
    title: "Subsequent Payments Continue",
    desc: "The next payment picks up from where the last one left off. Outstanding amounts shrink with every payment.",
    accent: "text-sky-600 bg-sky-50",
  },
  {
    num: 5,
    icon: CheckCircle2,
    title: "Fully Paid",
    desc: 'When the total balance reaches zero the invoice status automatically changes to "Paid".',
    accent: "text-emerald-600 bg-emerald-50",
  },
] as const;

function ExampleDiagram() {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white">
      {/* Example header */}
      <div className="border-b border-slate-200 bg-slate-100/60 px-4 py-2.5">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Example
        </p>
      </div>

      <div className="space-y-4 p-4">
        {/* Invoice breakdown */}
        <div className="flex flex-col gap-1.5">
          <p className="text-sm font-semibold text-slate-800">
            Invoice #INV-001 — Total{" "}
            <span className="text-blue-700">{formatCompanyMoney(1200, null, { decimals: 0 })}</span>
          </p>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1 rounded-full bg-blue-50 px-2.5 py-0.5 font-medium text-blue-700 ring-1 ring-blue-200/60">
              Rent {formatCompanyMoney(600, null, { decimals: 0 })}
            </span>
            <span className="text-slate-400">+</span>
            <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2.5 py-0.5 font-medium text-violet-700 ring-1 ring-violet-200/60">
              Security deposit {formatCompanyMoney(600, null, { decimals: 0 })}
            </span>
          </div>
        </div>

        {/* Arrow */}
        <div className="flex items-center gap-2 pl-1">
          <div className="h-6 w-px bg-slate-300" />
          <span className="text-xs text-slate-400">Tenant pays</span>
          <span className="text-sm font-bold text-amber-700">{formatCompanyMoney(700, null, { decimals: 0 })}</span>
        </div>

        {/* Allocation result */}
        <div className="rounded-lg border border-dashed border-slate-300 bg-white p-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
            Allocation result
          </p>
          <div className="grid grid-cols-2 gap-3">
            {/* Rent */}
            <div className="rounded-lg bg-blue-50/70 p-2.5">
              <p className="text-[10px] font-medium uppercase tracking-wider text-blue-500">
                Rent
              </p>
              <p className="mt-1 text-sm font-bold text-blue-700">{formatCompanyMoney(100, null, { decimals: 0 })} paid</p>
              <p className="mt-0.5 text-[10px] text-amber-600">
                {formatCompanyMoney(500, null, { decimals: 0 })} remaining
              </p>
            </div>
            {/* Deposit */}
            <div className="rounded-lg bg-violet-50/70 p-2.5">
              <p className="text-[10px] font-medium uppercase tracking-wider text-violet-500">
                Security Deposit
              </p>
              <p className="mt-1 text-sm font-bold text-violet-700">
                {formatCompanyMoney(600, null, { decimals: 0 })} paid
              </p>
              <div className="mt-1 flex items-center gap-1">
                <CheckCircle2 className="size-3 text-emerald-500" />
                <span className="text-[10px] font-medium text-emerald-600">
                  Fully covered
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Remaining balance */}
        <div className="flex items-center justify-between rounded-lg bg-amber-50/60 px-3 py-2 ring-1 ring-amber-200/60">
          <span className="text-xs font-medium text-amber-800">
            Outstanding balance
          </span>
          <span className="text-sm font-bold tabular-nums text-amber-700">
            {formatCompanyMoney(500, null, { decimals: 0 })}
          </span>
        </div>

        <p className="text-center text-[10px] text-slate-400">
          Next payment continues from where this left off
        </p>
      </div>
    </div>
  );
}

export function PartialPaymentGuide() {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 text-xs text-muted-foreground hover:text-foreground"
        >
          <HelpCircle className="size-3.5" />
          How partial payments work
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] max-w-xl overflow-y-auto">
        <DialogHeader>
          <div className="mb-1 flex items-center gap-2">
            <div className="flex size-9 items-center justify-center rounded-lg bg-blue-50 text-blue-600 shadow-sm ring-1 ring-blue-200/50">
              <CircleCurrencyIcon className="size-5" />
            </div>
            <DialogTitle className="text-lg">
              How Partial Payments Work
            </DialogTitle>
          </div>
          <DialogDescription>
            Understand how payments are allocated when a tenant pays less than
            the full invoice amount.
          </DialogDescription>
        </DialogHeader>

        {/* Steps */}
        <div className="relative mt-2 space-y-0">
          {STEPS.map((step, idx) => {
            const Icon = step.icon;
            const isLast = idx === STEPS.length - 1;
            return (
              <div key={step.num} className="relative flex gap-3 pb-4">
                {/* Timeline connector */}
                {!isLast && (
                  <div className="absolute left-4 top-9 h-[calc(100%-24px)] w-px bg-slate-200" />
                )}

                {/* Icon */}
                <div
                  className={cn(
                    "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-lg",
                    step.accent,
                  )}
                >
                  <Icon className="size-4" />
                </div>

                {/* Text */}
                <div className="min-w-0 pt-0.5">
                  <p className="text-sm font-semibold text-slate-800">
                    {step.title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                    {step.desc}
                  </p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Visual example */}
        <ExampleDiagram />

        <div className="mt-2 flex justify-end">
          <Button variant="outline" size="sm" onClick={() => setOpen(false)}>
            Got it
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
