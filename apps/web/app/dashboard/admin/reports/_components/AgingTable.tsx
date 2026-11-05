"use client";

import Link from "@/lib/portal-link";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Card } from "@/components/ui/card";
import { formatMoney } from "./types";
import { sortByUnit } from "@/lib/unit-order";

export type AgingRow = {
  scheduleId: string;
  leaseId: string;
  dueDate: string;
  expectedAmount: number;
  paidAmount: number;
  outstanding: number;
  agingBucket: string;
  daysPastDue: number;
  unitNumber: string;
  buildingName: string;
  primaryTenantName: string | null;
};

export function AgingTable({ rows: rawRows }: { rows: AgingRow[] }) {
  // Unit order (building, then unit number); oldest due date first per unit.
  const rows = sortByUnit(
    [...rawRows].sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    (r) => r.buildingName,
    (r) => r.unitNumber,
  );
  return (
    <Card className="rounded-2xl border border-zinc-200 bg-white p-2 shadow-sm md:p-4">
      <h2 className="mb-3 px-2 text-lg font-semibold text-zinc-900">Overdue schedules</h2>
      <div className="max-h-[480px] overflow-auto rounded-xl border border-zinc-100">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Due</TableHead>
              <TableHead>Unit</TableHead>
              <TableHead>Building</TableHead>
              <TableHead>Tenant</TableHead>
              <TableHead>Bucket</TableHead>
              <TableHead className="text-right">Outstanding</TableHead>
              <TableHead className="w-[100px]">Lease</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-sm text-zinc-500">
                  No overdue rows in scope.
                </TableCell>
              </TableRow>
            ) : (
              rows.map((r) => (
                <TableRow key={r.scheduleId}>
                  <TableCell className="whitespace-nowrap text-sm">
                    {r.dueDate?.slice(0, 10)}
                  </TableCell>
                  <TableCell className="text-sm">{r.unitNumber}</TableCell>
                  <TableCell className="text-sm">{r.buildingName}</TableCell>
                  <TableCell className="text-sm">{r.primaryTenantName ?? "—"}</TableCell>
                  <TableCell className="text-sm">{r.agingBucket}</TableCell>
                  <TableCell className="text-right text-sm tabular-nums">
                    {formatMoney(r.outstanding)}
                  </TableCell>
                  <TableCell>
                    <Link
                      href={`/dashboard/admin/leases/${r.leaseId}`}
                      className="text-primary text-sm font-medium hover:underline"
                    >
                      Open
                    </Link>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
