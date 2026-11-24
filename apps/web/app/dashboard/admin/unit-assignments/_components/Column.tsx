"use client";

import { ColumnDef } from "@tanstack/react-table";
import {
  Building2,
  Eye,
  Pencil,
  Settings2,
  User,
} from "lucide-react";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  dataTableUpdatedAtColumn,
  EntityContextCell,
  StatusPill,
  stopRowClick,
} from "@/components/ui/data-table-cells";
import {
  OCCUPANCY_LABELS,
  OCCUPANCY_TONES,
  UNIT_STATUS_LABELS,
  UNIT_STATUS_TONES,
} from "../../owners/_components/occupancy";
import { formatFeeSummary } from "../../owners/_components/FeeSettingsDialog";
import type { AssignmentRow } from "./types";

type ActionsProps = {
  row: AssignmentRow;
  onEdit: (row: AssignmentRow) => void;
  onSetFee: (row: AssignmentRow) => void;
};

function AssignmentActions({ row, onEdit, onSetFee }: ActionsProps) {
  const isRental = row.assignment?.occupancyType === "RENTAL";

  return (
    <div className="flex items-center justify-end gap-1.5" data-no-row-click>
      <ActionIconBtn
        href={`/dashboard/admin/unit-assignments/${row.id}`}
        label="View assignment"
        icon={Eye}
        className="bg-sky-500 hover:bg-sky-600"
      />
      <ActionIconBtn
        label="Edit assignment"
        icon={Pencil}
        className="bg-slate-500 hover:bg-slate-600"
        onClick={() => onEdit(row)}
      />
      {isRental && (
        <span onClick={stopRowClick} onKeyDown={stopRowClick}>
          <ActionIconBtn
            label={row.feeSettings ? "Edit fees" : "Set fee"}
            icon={Settings2}
            className="bg-teal-600 hover:bg-teal-700"
            onClick={() => onSetFee(row)}
          />
        </span>
      )}
    </div>
  );
}

export function getAssignmentColumns(handlers: {
  onEdit: (row: AssignmentRow) => void;
  onSetFee: (row: AssignmentRow) => void;
}): ColumnDef<AssignmentRow>[] {
  return [
    dataTableSelectColumn<AssignmentRow>(),
    dataTableIndexColumn<AssignmentRow>(),
    {
      id: "unit",
      header: "Unit",
      cell: ({ row }) => (
        <EntityContextCell
          icon={Building2}
          title={`${row.original.building ? `${row.original.building.name} — ` : ""}${row.original.unitNumber}`}
          subtitle={`Floor ${row.original.floorNumber}`}
          meta={
            UNIT_STATUS_LABELS[row.original.status] ?? row.original.status
          }
        />
      ),
    },
    {
      id: "owner",
      header: "Owner",
      cell: ({ row }) => {
        const a = row.original.assignment;
        if (!a) {
          return <span className="text-sm text-slate-400">Unassigned</span>;
        }
        return (
          <EntityContextCell
            icon={User}
            title={a.owner.name}
            subtitle={a.owner.email}
          />
        );
      },
    },
    {
      id: "occupancy",
      header: "Occupancy",
      cell: ({ row }) => {
        const occ = row.original.assignment?.occupancyType;
        if (!occ) {
          return (
            <StatusPill
              label="Unassigned"
              tone="bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
            />
          );
        }
        return (
          <StatusPill
            label={OCCUPANCY_LABELS[occ]}
            tone={OCCUPANCY_TONES[occ]}
          />
        );
      },
    },
    {
      id: "tenant",
      header: "Tenant / lease",
      cell: ({ row }) => {
        const lease = row.original.activeLease;
        if (!lease) {
          return <span className="text-sm text-slate-400">No active lease</span>;
        }
        if (lease.occupantType === "OWNER") {
          return (
            <span className="text-sm text-slate-600">Owner-occupied lease</span>
          );
        }
        const name = lease.tenant?.displayName;
        return name ? (
          <EntityContextCell title={name} subtitle="Active tenant lease" />
        ) : (
          <span className="text-sm text-slate-600">Tenant lease</span>
        );
      },
    },
    {
      id: "fees",
      header: "Owner fees",
      cell: ({ row }) => {
        if (row.original.assignment?.occupancyType !== "RENTAL") {
          return <span className="text-sm text-slate-400">—</span>;
        }
        const summary = formatFeeSummary(row.original.feeSettings);
        return (
          <span className="text-sm text-slate-700">
            {summary ?? "Not configured"}
          </span>
        );
      },
    },
    {
      id: "unitStatus",
      header: "Unit status",
      cell: ({ row }) => (
        <StatusPill
          label={
            UNIT_STATUS_LABELS[row.original.status] ?? row.original.status
          }
          tone={
            UNIT_STATUS_TONES[row.original.status] ??
            "bg-slate-100 text-slate-600 ring-1 ring-slate-400/15"
          }
        />
      ),
    },
    dataTableUpdatedAtColumn<AssignmentRow>(),
    dataTableActionsColumn<AssignmentRow>((row) => (
      <AssignmentActions
        row={row}
        onEdit={handlers.onEdit}
        onSetFee={handlers.onSetFee}
      />
    )),
  ];
}
