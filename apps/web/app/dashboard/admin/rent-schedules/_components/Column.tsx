"use client";

import { ColumnDef } from "@tanstack/react-table";
import Link from "@/lib/portal-link";
import type { AggregatedScheduleRow } from "./types";
import {
  RENT_SCHEDULE_STATUS_LABELS,
  formatCurrency,
  formatDate,
  scheduleStatusTone,
} from "../../leases/_components/types";
import { ScheduleInvoiceCell } from "@/app/dashboard/admin/leases/_components/ScheduleTable";

export const columns: ColumnDef<AggregatedScheduleRow>[] = [
  {
    id: "location",
    header: "Lease / unit",
    cell: ({ row }) => (
      <div className="space-y-0.5">
        <div className="font-semibold text-slate-900">
          {row.original.tenantName}
        </div>
        <div className="text-xs text-slate-500">
          {row.original.buildingName}
          {row.original.contractNumber
            ? ` · ${row.original.contractNumber}`
            : ""}
        </div>
      </div>
    ),
  },
  {
    id: "period",
    header: "Period",
    cell: ({ row }) => {
      const s = row.original.schedule;
      return (
        <span className="text-sm text-slate-700">
          {formatDate(s.periodStartDate)} — {formatDate(s.periodEndDate)}
        </span>
      );
    },
  },
  {
    id: "due",
    header: "Due",
    cell: ({ row }) => (
      <span className="text-sm font-medium">
        {formatDate(row.original.schedule.dueDate)}
      </span>
    ),
  },
  {
    id: "amounts",
    header: "Expected / paid",
    cell: ({ row }) => {
      const s = row.original.schedule;
      return (
        <div className="text-sm">
          <div>{formatCurrency(s.expectedAmount)}</div>
          <div className="text-xs text-slate-500">
            Paid {formatCurrency(s.paidAmount)}
          </div>
        </div>
      );
    },
  },
  {
    id: "status",
    header: "Status",
    cell: ({ row }) => {
      const s = row.original.schedule;
      return (
        <span
          className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${scheduleStatusTone(s.status)}`}
        >
          {RENT_SCHEDULE_STATUS_LABELS[s.status]}
        </span>
      );
    },
  },
  {
    id: "invoice",
    header: "Invoice",
    cell: ({ row }) => (
      <ScheduleInvoiceCell invoice={row.original.schedule.invoice} />
    ),
  },
  {
    id: "link",
    header: "",
    cell: ({ row }) => (
      <Link
        href={`/dashboard/admin/leases/${row.original.leaseId}/manage?tab=schedules`}
        className="text-sm font-medium text-violet-700 hover:underline"
      >
        Open lease
      </Link>
    ),
  },
];
