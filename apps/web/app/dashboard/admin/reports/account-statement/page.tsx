"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ColumnDef } from "@tanstack/react-table";
import { Landmark } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { DataTable } from "@/components/ui/data-table";
import { ReportLayout } from "../_components/ReportLayout";
import { ReportHeader } from "../_components/ReportHeader";
import { ReportFilters } from "../_components/ReportFilters";
import {
  buildReportParams,
  useDateRangeFilters,
  useReportAccounts,
} from "../_components/useReportQuery";
import { formatMoney } from "../_components/types";

type Row = {
  date: string;
  description: string;
  reference: string;
  debit: number;
  credit: number;
  balance: number;
};

type Response = {
  account: {
    id: string;
    name: string;
    type: string;
    openingBalance: number | null;
    openingDate: string | null;
  };
  openingBalance: number;
  closingBalance: number;
  totalDebits: number;
  totalCredits: number;
  rows: Row[];
};

const columns: ColumnDef<Row>[] = [
  {
    accessorKey: "date",
    header: "Date",
    cell: ({ row }) => new Date(row.original.date).toLocaleDateString(),
  },
  { accessorKey: "description", header: "Description" },
  { accessorKey: "reference", header: "Reference" },
  {
    accessorKey: "debit",
    header: "Debit",
    cell: ({ row }) =>
      row.original.debit > 0 ? formatMoney(row.original.debit) : "—",
  },
  {
    accessorKey: "credit",
    header: "Credit",
    cell: ({ row }) =>
      row.original.credit > 0 ? formatMoney(row.original.credit) : "—",
  },
  {
    accessorKey: "balance",
    header: "Balance",
    cell: ({ row }) => formatMoney(row.original.balance),
  },
];

export default function AccountStatementReportPage() {
  const { data: accounts = [] } = useReportAccounts();
  const dates = useDateRangeFilters();
  const [draftAccountId, setDraftAccountId] = useState("");
  const [accountId, setAccountId] = useState("");

  const queryString = useMemo(
    () =>
      buildReportParams({
        accountId: accountId || undefined,
        dateFrom: dates.from,
        dateTo: dates.to,
      }),
    [accountId, dates.from, dates.to],
  );

  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ["reports", "account-statement", queryString],
    enabled: !!accountId,
    queryFn: async () => {
      const res = await apiFetch<Response>(
        `/api/v1/admin/reports/account-statement${queryString}`,
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return res.data;
    },
  });

  const apply = () => {
    dates.apply();
    setAccountId(draftAccountId);
    refetch();
  };

  return (
    <ReportLayout>
      <ReportHeader
        icon={Landmark}
        iconClass="bg-rose-100 text-rose-700"
        title="Cash & Bank Statement"
        subtitle="Every transaction of the selected Cash & Bank Account, starting from its Opening Balance."
      />

      <ReportFilters
        dateFrom={dates.draftFrom}
        dateTo={dates.draftTo}
        onDateFromChange={dates.setDraftFrom}
        onDateToChange={dates.setDraftTo}
        accountId={draftAccountId}
        accounts={accounts}
        onAccountChange={setDraftAccountId}
        onApply={apply}
        isLoading={isFetching}
      />

      {!accountId ? (
        <p className="text-sm text-slate-500">Select a Cash & Bank Account and click Filter.</p>
      ) : isLoading ? (
        <p className="text-sm text-slate-500">Loading statement…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-slate-900 px-5 py-4 text-white shadow-sm">
            <p className="text-sm text-slate-300">{data.account.type} account</p>
            <p className="text-lg font-semibold">{data.account.name}</p>
            <p className="text-xs text-slate-400">
              {data.account.openingDate
                ? `Opening Balance ${formatMoney(data.account.openingBalance ?? 0)} on ${new Date(data.account.openingDate).toLocaleDateString()}`
                : "Opening Balance not set"}
            </p>
            <div className="mt-3 grid gap-4 sm:grid-cols-4 text-sm">
              <div>
                <p className="text-slate-400">Balance at start</p>
                <p className="font-semibold tabular-nums">
                  {formatMoney(data.openingBalance)}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Debits</p>
                <p className="font-semibold tabular-nums">
                  {formatMoney(data.totalDebits)}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Credits</p>
                <p className="font-semibold tabular-nums">
                  {formatMoney(data.totalCredits)}
                </p>
              </div>
              <div>
                <p className="text-slate-400">Closing</p>
                <p className="font-semibold tabular-nums">
                  {formatMoney(data.closingBalance)}
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <DataTable columns={columns} data={data.rows} searchColumn="description" />
          </div>
        </>
      ) : null}
    </ReportLayout>
  );
}
