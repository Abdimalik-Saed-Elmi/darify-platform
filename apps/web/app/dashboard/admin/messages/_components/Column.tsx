"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Mail, MessageSquare, Phone } from "lucide-react";
import type { OutboundChannel, OutboundMessageRow, OutboundStatus } from "./types";
import { CHANNEL_LABELS, STATUS_LABELS } from "./types";

function ChannelBadge({ channel }: { channel: OutboundChannel }) {
  const Icon =
    channel === "EMAIL" ? Mail : channel === "SMS" ? Phone : MessageSquare;
  const tone =
    channel === "EMAIL"
      ? "bg-sky-50 text-sky-800 ring-sky-200"
      : channel === "SMS"
        ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
        : "bg-teal-50 text-teal-800 ring-teal-200";
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${tone}`}
    >
      <Icon className="h-3.5 w-3.5" />
      {CHANNEL_LABELS[channel]}
    </span>
  );
}

function StatusBadge({ status }: { status: OutboundStatus }) {
  const tone =
    status === "SENT"
      ? "bg-emerald-50 text-emerald-800"
      : status === "FAILED"
        ? "bg-rose-50 text-rose-800"
        : "bg-amber-50 text-amber-800";
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

function formatWhen(iso: string) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function buildColumns(
  onOpen: (row: OutboundMessageRow) => void,
): ColumnDef<OutboundMessageRow>[] {
  return [
    {
      accessorKey: "channel",
      header: "Channel",
      cell: ({ row }) => <ChannelBadge channel={row.original.channel} />,
    },
    {
      accessorKey: "to",
      header: "Recipient",
      cell: ({ row }) => (
        <button
          type="button"
          onClick={() => onOpen(row.original)}
          className="text-left font-medium text-slate-900 transition hover:text-slate-600"
        >
          {row.original.to}
        </button>
      ),
    },
    {
      id: "preview",
      header: "Preview",
      cell: ({ row }) => {
        const subject = row.original.subject?.trim();
        const body = row.original.body.replace(/\s+/g, " ").trim();
        return (
          <button
            type="button"
            onClick={() => onOpen(row.original)}
            className="max-w-[280px] text-left"
          >
            {subject ? (
              <p className="truncate text-sm font-medium text-slate-800">
                {subject}
              </p>
            ) : null}
            <p className="truncate text-sm text-slate-500">{body}</p>
          </button>
        );
      },
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <StatusBadge status={row.original.status} />,
    },
    {
      accessorKey: "createdAt",
      header: "Sent",
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-sm text-slate-600">
          {formatWhen(row.original.createdAt)}
        </span>
      ),
    },
    {
      id: "sentBy",
      header: "By",
      cell: ({ row }) => (
        <span className="text-sm text-slate-600">
          {row.original.sentBy?.name ?? "—"}
        </span>
      ),
    },
  ];
}
