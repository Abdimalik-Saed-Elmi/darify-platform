"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Inbox,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Search,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { buildColumns } from "./Column";
import { ComposeMessageDialog } from "./ComposeMessageDialog";
import { MessageDetailSheet } from "./MessageDetailSheet";
import type { OutboundMessageRow } from "./types";
import { DateInput } from "@/components/ui/date-input";

const PAGE_SIZE = 25;

function buildQuery(filters: {
  search: string;
  channel: string;
  status: string;
  from: string;
  toDate: string;
  page: number;
  limit: number;
}) {
  const params = new URLSearchParams();
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  if (filters.search.trim()) params.set("search", filters.search.trim());
  if (filters.channel && filters.channel !== "_all") {
    params.set("channel", filters.channel);
  }
  if (filters.status && filters.status !== "_all") {
    params.set("status", filters.status);
  }
  if (filters.from) params.set("from", filters.from);
  if (filters.toDate) params.set("to", filters.toDate);
  return `/api/v1/admin/messages?${params.toString()}`;
}

export function MessagesList() {
  const [search, setSearch] = useState("");
  const [channel, setChannel] = useState("_all");
  const [status, setStatus] = useState("_all");
  const [from, setFrom] = useState("");
  const [toDate, setToDate] = useState("");
  const [page, setPage] = useState(1);
  const [composeOpen, setComposeOpen] = useState(false);
  const [selected, setSelected] = useState<OutboundMessageRow | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  const filters = useMemo(
    () => ({
      search,
      channel,
      status,
      from,
      toDate,
      page,
      limit: PAGE_SIZE,
    }),
    [search, channel, status, from, toDate, page],
  );

  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ["admin-outbound-messages", filters],
    queryFn: async () => {
      const res = await apiFetch<OutboundMessageRow[]>(buildQuery(filters));
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load messages");
      }
      return {
        rows: res.data || [],
        pagination: res.pagination,
      };
    },
    staleTime: 20_000,
  });

  const rows = data?.rows ?? [];
  const total = data?.pagination?.total ?? rows.length;
  const totalPages =
    data?.pagination?.totalPages ??
    Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasPrev = page > 1;
  const hasNext = page < totalPages || rows.length === PAGE_SIZE;

  const columns = useMemo(
    () =>
      buildColumns((row) => {
        setSelected(row);
        setDetailOpen(true);
      }),
    [],
  );

  const sentCount = useMemo(
    () => rows.filter((r) => r.status === "SENT").length,
    [rows],
  );
  const failedCount = useMemo(
    () => rows.filter((r) => r.status === "FAILED").length,
    [rows],
  );

  if (error) {
    return (
      <div className="rounded-3xl border border-rose-200 bg-white p-8 shadow-sm">
        <div className="mb-3 flex items-center gap-3 text-rose-700">
          <AlertCircle className="h-5 w-5" />
          <h1 className="text-xl font-semibold">Failed to load messages</h1>
        </div>
        <p className="text-sm text-slate-600">
          {error instanceof Error ? error.message : "Unexpected error"}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-teal-50/40 p-8 shadow-sm">
        <div
          className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-teal-100/40 blur-3xl"
          aria-hidden
        />
        <div className="relative flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-teal-800/80">
              <Inbox className="h-4 w-4" />
              <span className="text-xs font-semibold uppercase tracking-[0.14em]">
                Outbound
              </span>
            </div>
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900">
              Messages
            </h1>
            <p className="max-w-lg text-sm leading-relaxed text-slate-600">
              Inbox of every email, WhatsApp, and SMS the system has sent — plus
              a compose flow for new outbound messages.
            </p>
          </div>
          <Button
            type="button"
            onClick={() => setComposeOpen(true)}
            className="gap-2 rounded-full bg-slate-900 px-5 py-2.5 text-white shadow-sm transition hover:bg-slate-800 hover:shadow-md"
          >
            <Plus className="h-4 w-4" />
            Compose
          </Button>
        </div>
      </section>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                On this page
              </p>
              <p className="mt-1 text-2xl font-semibold text-slate-900">
                {rows.length}
              </p>
            </div>
            <div className="rounded-xl bg-slate-100 p-2.5 text-slate-600">
              <Inbox className="h-5 w-5" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Sent
              </p>
              <p className="mt-1 text-2xl font-semibold text-emerald-700">
                {sentCount}
              </p>
            </div>
            <div className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
              <Mail className="h-5 w-5" />
            </div>
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-slate-300">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-400">
                Failed
              </p>
              <p className="mt-1 text-2xl font-semibold text-rose-700">
                {failedCount}
              </p>
            </div>
            <div className="rounded-xl bg-rose-50 p-2.5 text-rose-700">
              <Phone className="h-5 w-5" />
            </div>
          </div>
        </div>
      </div>

      <section className="rounded-3xl border border-slate-200 bg-white/90 p-6 shadow-sm backdrop-blur">
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
          <div className="space-y-2 lg:col-span-2">
            <Label className="text-xs text-slate-500">Search recipient</Label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={search}
                onChange={(e) => {
                  setPage(1);
                  setSearch(e.target.value);
                }}
                placeholder="Email, phone, subject, or body…"
                className="border-slate-200 pl-9"
              />
            </div>
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-slate-500">Channel</Label>
            <Select
              value={channel}
              onValueChange={(v) => {
                setPage(1);
                setChannel(v);
              }}
            >
              <SelectTrigger className="border-slate-200">
                <SelectValue placeholder="All channels" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">All channels</SelectItem>
                <SelectItem value="EMAIL">Email</SelectItem>
                <SelectItem value="SMS">SMS</SelectItem>
                <SelectItem value="WHATSAPP">WhatsApp</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label className="text-xs text-slate-500">Status</Label>
            <Select
              value={status}
              onValueChange={(v) => {
                setPage(1);
                setStatus(v);
              }}
            >
              <SelectTrigger className="border-slate-200">
                <SelectValue placeholder="All statuses" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="_all">All statuses</SelectItem>
                <SelectItem value="SENT">Sent</SelectItem>
                <SelectItem value="FAILED">Failed</SelectItem>
                <SelectItem value="PENDING">Pending</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-2">
              <Label className="text-xs text-slate-500">From</Label>
              <DateInput
                value={from}
                onChange={(e) => {
                  setPage(1);
                  setFrom(e.target.value);
                }}
                className="border-slate-200"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-xs text-slate-500">To</Label>
              <DateInput
                value={toDate}
                onChange={(e) => {
                  setPage(1);
                  setToDate(e.target.value);
                }}
                className="border-slate-200"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-3xl border border-slate-200 bg-white p-2 shadow-sm sm:p-4">
        {isLoading ? (
          <DataTableSkeleton />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-slate-100 text-slate-500">
              <MessageSquare className="h-7 w-7" />
            </div>
            <h2 className="text-lg font-semibold text-slate-900">
              No messages yet
            </h2>
            <p className="mt-2 max-w-sm text-sm text-slate-500">
              Outbound email, WhatsApp, and SMS will appear here. Compose one to
              get started.
            </p>
            <Button
              type="button"
              onClick={() => setComposeOpen(true)}
              className="mt-6 gap-2 rounded-full bg-slate-900 text-white hover:bg-slate-800"
            >
              <Plus className="h-4 w-4" />
              Compose message
            </Button>
          </div>
        ) : (
          <>
            <DataTable
              columns={columns}
              data={rows}
              variant="clean"
              hidePagination
              hideToolbar
              externalPagination={{ pageIndex: page - 1, pageSize: PAGE_SIZE }}
            />
            <div className="border-t border-slate-100 px-2 py-3">
              <DataTablePaginationControls
                pageIndex={page - 1}
                pageSize={PAGE_SIZE}
                pageCount={totalPages}
                totalRows={total || undefined}
                canPreviousPage={hasPrev}
                canNextPage={hasNext}
                onPageChange={(next) => setPage(next + 1)}
                showPageSize={false}
                label={
                  <>
                    Page {page}
                    {total ? ` · ${total} total` : ""}
                    {isFetching ? " · refreshing…" : ""}
                  </>
                }
              />
            </div>
          </>
        )}
      </section>

      <ComposeMessageDialog open={composeOpen} onOpenChange={setComposeOpen} />
      <MessageDetailSheet
        message={selected}
        open={detailOpen}
        onOpenChange={setDetailOpen}
      />
    </div>
  );
}
