"use client";

// Follows: app/dashboard/admin/units/_components/Column.tsx (catalogue row 19)
// Unit identity column, a state pill in the Occupancy column's place, the price in a numericColMeta column.
// No Delete action: a listing leaves by a state change (pattern 10, four verbs).

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { Edit, Eye, Layers } from "lucide-react";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableUpdatedAtColumn,
  fillColMeta,
  NaCell,
  numericColMeta,
  StackedCell,
  StatusPill,
  shrinkColMeta,
} from "@/components/ui/data-table-cells";
import { CurrencyIcon } from "@/components/ui/currency-icon";
import { formatMoney } from "@/lib/money";
import { minorToMajor } from "@/lib/association-statements";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import {
  LISTING_STATE_LABELS,
  LISTING_STATE_TONES,
  POSSESSION_LABELS,
  POSSESSION_TONES,
  type ListingState,
  type ListingTableRow,
} from "./types";

export const statusFilterFn: FilterFn<ListingTableRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) return true;
  return row.getValue(columnId) === filterValue[0];
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  status: (Object.keys(LISTING_STATE_LABELS) as ListingState[]).map((s) => ({ label: LISTING_STATE_LABELS[s], value: s })),
};

export function buildColumns(readOnly: boolean): ColumnDef<ListingTableRow>[] {
  return [
    dataTableIndexColumn<ListingTableRow>(),
    {
      accessorKey: "unitNumber",
      header: "Unit",
      meta: fillColMeta,
      cell: ({ row }) => {
        const l = row.original;
        const secondary = [l.buildingName, l.floorNumber != null ? `Floor ${l.floorNumber}` : null].filter(Boolean).join(" · ");
        return (
          <div className="flex min-w-0 w-full items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-slate-50">
              <Layers className="h-4 w-4 text-slate-400" />
            </div>
            <StackedCell primary={l.unitNumber} secondary={secondary || null} />
          </div>
        );
      },
    },
    {
      accessorKey: "askingPriceMinor",
      header: "Asking price",
      meta: numericColMeta,
      cell: ({ row }) => (
        <span className="inline-flex items-center justify-end gap-1.5 text-sm font-semibold tabular-nums text-slate-900">
          <CurrencyIcon className="h-3.5 w-3.5 text-slate-400" />
          {formatMoney(minorToMajor(row.original.askingPriceMinor), row.original.currency).replace(/^\$/, "")}
        </span>
      ),
    },
    {
      id: "possession",
      accessorKey: "possession",
      header: "Possession",
      meta: shrinkColMeta,
      cell: ({ row }) => {
        const l = row.original;
        return (
          <div className="flex flex-col items-start gap-0.5">
            <StatusPill label={POSSESSION_LABELS[l.possession]} tone={POSSESSION_TONES[l.possession]} />
            {l.possession === "SUBJECT_TO_TENANCY" && l.tenancyEndsOn ? (
              <span className="text-[11px] text-slate-500">until {formatOwnerInvoiceDate(l.tenancyEndsOn)}</span>
            ) : null}
          </div>
        );
      },
    },
    {
      id: "availableFrom",
      accessorKey: "availableFrom",
      header: "Available from",
      meta: shrinkColMeta,
      cell: ({ row }) =>
        row.original.availableFrom ? (
          <span className="text-sm tabular-nums text-slate-700">{formatOwnerInvoiceDate(row.original.availableFrom)}</span>
        ) : (
          <NaCell />
        ),
    },
    {
      id: "status",
      accessorFn: (l) => l.state,
      header: "State",
      filterFn: statusFilterFn,
      meta: shrinkColMeta,
      cell: ({ row }) => <StatusPill label={LISTING_STATE_LABELS[row.original.state]} tone={LISTING_STATE_TONES[row.original.state]} />,
    },
    dataTableUpdatedAtColumn<ListingTableRow>(),
    dataTableActionsColumn<ListingTableRow>((listing) => (
      <div className="flex items-center justify-end gap-1.5" data-no-row-click>
        <ActionIconBtn
          href={`/dashboard/admin/real-estate/listings/${listing.id}`}
          label="View listing"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        {!readOnly ? (
          <ActionIconBtn
            href={`/dashboard/admin/real-estate/listings/${listing.id}/edit`}
            label="Edit listing"
            icon={Edit}
            className="bg-orange-500 hover:bg-orange-600"
          />
        ) : null}
      </div>
    )),
  ];
}
