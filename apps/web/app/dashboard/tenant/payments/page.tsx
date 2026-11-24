"use client";

import Link from "next/link";
import { TenantPageShell } from "../_components/TenantPageShell";
import { TenantPaymentHistoryList } from "./_components/PaymentHistoryList";

export default function TenantPaymentsPage() {
  return (
    <TenantPageShell>
      <div className="space-y-6">
        <div>
          <nav className="mb-2 text-sm text-slate-500">
            <Link href="/dashboard/tenant" className="hover:text-slate-900">
              Home
            </Link>
            <span className="mx-2 text-slate-300">/</span>
            <span className="font-medium text-slate-900">Payments</span>
          </nav>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Payment history
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            All payments recorded against your invoices, including Waafi Pay and refunds.
          </p>
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
          <TenantPaymentHistoryList />
        </div>
      </div>
    </TenantPageShell>
  );
}
