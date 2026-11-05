"use client";

import { useParams } from "next/navigation";
import Link from "@/lib/portal-link";
import { ChevronLeft } from "lucide-react";
import { AccountingShell } from "../../_components/AccountingShell";
import { AccountHistory } from "../../_components/AccountHistory";

export default function LedgerAccountPage() {
  const id = String(useParams().id);
  return (
    <AccountingShell
      title="Account history"
      subtitle="Every line on this Ledger Account, with the balance after each. Each line links to the record that made it."
      actions={
        <Link
          href="/dashboard/admin/accounting/chart-of-accounts"
          className="inline-flex h-9 items-center gap-1 rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          <ChevronLeft className="h-4 w-4" /> Chart of Accounts
        </Link>
      }
    >
      <AccountHistory ledgerAccountId={id} />
    </AccountingShell>
  );
}
