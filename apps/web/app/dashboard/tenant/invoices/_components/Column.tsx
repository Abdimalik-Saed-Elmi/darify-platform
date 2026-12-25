"use client";

import Link from "next/link";
import type { ColumnDef } from "@tanstack/react-table";
import { Eye, Smartphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { InvoiceRow } from "@/app/dashboard/admin/financial/_components/types";
import { formatMoney } from "@/app/dashboard/admin/financial/_components/types";
import { InvoiceStatusDisplay } from "@/app/dashboard/admin/financial/_components/InvoiceStatusDisplay";

type ColumnOpts = {
  waafiPayAvailable: boolean;
};

function canPayInvoice(inv: InvoiceRow, waafiPayAvailable: boolean) {
  return (
    waafiPayAvailable &&
    inv.allowWaafiPay !== false &&
    !["PAID", "CANCELLED"].includes(inv.status) &&
    inv.balance > 0
  );
}

export function columns({
  waafiPayAvailable,
}: ColumnOpts): ColumnDef<InvoiceRow>[] {
  return [
    {
      accessorKey: "invoiceNumber",
      header: "Invoice",
      cell: ({ row }) => (
        <Link
          href={`/dashboard/tenant/invoices/${row.original.id}`}
          className="font-medium text-sky-700 hover:underline"
        >
          {row.original.invoiceNumber}
        </Link>
      ),
    },
    {
      id: "property",
      header: "Property",
      cell: ({ row }) => (
        <span className="text-sm text-slate-600">
          {row.original.unit.building.name} · {row.original.unit.unitNumber}
        </span>
      ),
    },
    {
      accessorKey: "dueDate",
      header: "Due",
      cell: ({ row }) =>
        new Date(row.original.dueDate).toLocaleDateString(),
    },
    {
      accessorKey: "balance",
      header: "Balance",
      cell: ({ row }) => (
        <span className="font-semibold tabular-nums">
          {formatMoney(row.original.balance)}
        </span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <InvoiceStatusDisplay
          status={row.original.status}
          dueDate={row.original.dueDate}
        />
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => {
        const inv = row.original;
        const showPay = canPayInvoice(inv, waafiPayAvailable);

        return (
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button variant="outline" size="sm" className="border-slate-200" asChild>
              <Link href={`/dashboard/tenant/invoices/${inv.id}`}>
                <Eye className="mr-1.5 h-3.5 w-3.5" />
                Details
              </Link>
            </Button>
            {showPay && (
              <Button
                size="sm"
                className="bg-teal-600 hover:bg-teal-700"
                asChild
              >
                <Link href={`/dashboard/tenant/invoices/${inv.id}?pay=waafi`}>
                  <Smartphone className="mr-1.5 h-3.5 w-3.5" />
                  Pay
                </Link>
              </Button>
            )}
          </div>
        );
      },
    },
  ];
}
