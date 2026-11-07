"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DownloadAssocOwnerStatementPdfButton } from "@/components/pdf-html";
import {
  associationOwnerStatementPath,
  minorToMajor,
  type AssocOwnerStatement,
} from "@/lib/association-statements";
import { ReportLayout } from "../_components/ReportLayout";
import { ReportHeader } from "../_components/ReportHeader";
import { ReportFilters } from "../_components/ReportFilters";
import { useDateRangeFilters } from "../_components/useReportQuery";
import { formatMoney } from "../_components/types";

/**
 * Association owner statement (brief 8 section E), on the Tenant Statement
 * report's layout and filters. Association and owner are entered by id until
 * section B's association screens exist to pick them from.
 */
export default function AssociationOwnerStatementPage() {
  const dates = useDateRangeFilters();
  const [draft, setDraft] = useState({ associationId: "", personId: "" });
  const [ids, setIds] = useState({ associationId: "", personId: "" });
  const ready = !!ids.associationId && !!ids.personId;

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ["reports", "association-owner-statement", ids, dates.from, dates.to],
    enabled: ready,
    queryFn: async () => {
      const res = await apiFetch<AssocOwnerStatement>(
        associationOwnerStatementPath({ ...ids, from: dates.from, to: dates.to }),
      );
      if (!res.success || !res.data) throw new Error(res.error || "Failed");
      return res.data;
    },
  });
  const money = (minor: number) => formatMoney(minorToMajor(minor));

  return (
    <ReportLayout>
      <ReportHeader
        icon={FileText}
        iconClass="bg-indigo-100 text-indigo-700"
        title="Association Owner Statement"
        subtitle="Levies, payments, arrears and credit for one owner in one period."
      />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="assoc-id">Association id</Label>
          <Input id="assoc-id" value={draft.associationId} onChange={(e) => setDraft({ ...draft, associationId: e.target.value.trim() })} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="person-id">Owner (Person) id</Label>
          <Input id="person-id" value={draft.personId} onChange={(e) => setDraft({ ...draft, personId: e.target.value.trim() })} />
        </div>
      </div>

      <ReportFilters
        dateFrom={dates.draftFrom}
        dateTo={dates.draftTo}
        onDateFromChange={dates.setDraftFrom}
        onDateToChange={dates.setDraftTo}
        onApply={() => {
          dates.apply();
          setIds(draft);
        }}
        isLoading={isFetching}
      />

      {!ready ? (
        <p className="text-sm text-slate-500">Enter an association and an owner, then click Filter.</p>
      ) : isLoading ? (
        <p className="text-sm text-slate-500">Loading statement…</p>
      ) : error ? (
        <p className="text-sm text-red-600">{(error as Error).message}</p>
      ) : data ? (
        <>
          <div className="rounded-xl border border-slate-200 bg-slate-900 px-5 py-4 text-white shadow-sm">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-slate-300">{data.association.name}</p>
                <p className="text-lg font-semibold">{data.owner.name}</p>
              </div>
              <DownloadAssocOwnerStatementPdfButton statement={data} variant="secondary" />
            </div>
            <div className="mt-3 grid gap-4 sm:grid-cols-4 text-sm">
              <div><p className="text-slate-400">Opening balance</p><p className="font-semibold tabular-nums">{money(data.openingBalanceMinor)}</p></div>
              <div><p className="text-slate-400">Closing balance</p><p className="font-semibold tabular-nums">{money(data.closingBalanceMinor)}</p></div>
              <div><p className="text-slate-400">Arrears</p><p className="font-semibold tabular-nums">{money(data.arrears.totalMinor)}</p></div>
              <div><p className="text-slate-400">Credit held</p><p className="font-semibold tabular-nums">{money(data.creditMinor)}</p></div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr><th className="p-2">Date</th><th className="p-2">Description</th><th className="p-2 text-right">Levied</th><th className="p-2 text-right">Paid</th><th className="p-2 text-right">Balance</th></tr>
              </thead>
              <tbody>
                {data.lines.map((l, i) => (
                  <tr key={`${l.reference}-${i}`} className="border-t border-slate-100 align-top">
                    <td className="p-2">{new Date(l.date).toLocaleDateString()}</td>
                    <td className="p-2">
                      <p>{l.description} <span className="text-slate-400">{l.reference}</span></p>
                      {l.allocations?.map((a) => (
                        <p key={`${a.levyId}-${a.sequence}`} className="text-xs text-slate-500">{a.sequence}. Applied to {a.levyNumber}: {money(a.amountMinor)}</p>
                      ))}
                      {!!l.unappliedMinor && <p className="text-xs text-amber-700">Held as credit: {money(l.unappliedMinor)}</p>}
                    </td>
                    <td className="p-2 text-right tabular-nums">{l.debitMinor ? money(l.debitMinor) : "—"}</td>
                    <td className="p-2 text-right tabular-nums">{l.creditMinor ? money(l.creditMinor) : "—"}</td>
                    <td className="p-2 text-right tabular-nums">{money(l.balanceMinor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </ReportLayout>
  );
}
