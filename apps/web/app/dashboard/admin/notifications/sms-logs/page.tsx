"use client";

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { Button } from "@/components/ui/button";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type SmsMessageRow = {
  id: string;
  toPhone: string;
  body: string;
  senderId: string;
  status: string;
  providerMessageId: string | null;
  failureReason: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  batchId: string | null;
  createdBy: { id: string; name: string; email: string };
  user: { id: string; name: string; email: string } | null;
};

function buildQuery(filters: {
  page: number;
  limit: number;
  status: string;
  batchId: string;
}) {
  const params = new URLSearchParams();
  params.set("page", String(filters.page));
  params.set("limit", String(filters.limit));
  if (filters.status && filters.status !== "_all") {
    params.set("status", filters.status);
  }
  if (filters.batchId.trim()) params.set("batchId", filters.batchId.trim());
  const q = params.toString();
  return `/api/v1/admin/sms/messages${q ? `?${q}` : ""}`;
}

export default function AdminSmsLogsPage() {
  const [page, setPage] = useState(1);
  const limit = 25;
  const [status, setStatus] = useState("_all");
  const [batchId, setBatchId] = useState("");

  const filters = useMemo(
    () => ({
      page,
      limit,
      status,
      batchId,
    }),
    [page, limit, status, batchId],
  );

  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-sms-messages", filters],
    queryFn: async () => {
      const res = await apiFetch<SmsMessageRow[]>(buildQuery(filters));
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load logs");
      }
      return {
        rows: res.data ?? [],
        pagination: res.pagination,
      };
    },
  });

  const total = data?.pagination?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #e0e7ff 0%, #f8fafc 28%, #faf5ff 100%)",
      }}
    >
      <div className="mx-auto max-w-7xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="gap-2">
          <Link href="/dashboard/admin/notifications">
            <ArrowLeft className="h-4 w-4" />
            Back to SMS
          </Link>
        </Button>

        <Card className="border-slate-200 shadow-lg">
          <CardHeader>
            <CardTitle className="text-2xl">SMS logs</CardTitle>
            <CardDescription>
              Audit trail for Hormuud outbound messages and delivery callbacks.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-4">
              <div className="space-y-1">
                <Label className="text-xs">Status</Label>
                <Select value={status} onValueChange={(v) => { setStatus(v); setPage(1); }}>
                  <SelectTrigger className="w-[160px] rounded-xl">
                    <SelectValue placeholder="All" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_all">All</SelectItem>
                    <SelectItem value="PENDING">Pending</SelectItem>
                    <SelectItem value="SENT">Sent</SelectItem>
                    <SelectItem value="DELIVERED">Delivered</SelectItem>
                    <SelectItem value="FAILED">Failed</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Batch ID</Label>
                <Input
                  value={batchId}
                  onChange={(e) => {
                    setBatchId(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Filter by batch…"
                  className="w-[240px] rounded-xl font-mono text-sm"
                />
              </div>
            </div>

            {isLoading ? (
              <p className="text-sm text-slate-600">Loading…</p>
            ) : error ? (
              <p className="text-sm text-red-600">
                {(error as Error).message || "Error"}
              </p>
            ) : (
              <>
                <div className="rounded-xl border border-slate-200 bg-white">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>To</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead>Message ID</TableHead>
                        <TableHead>Sent</TableHead>
                        <TableHead>Delivered</TableHead>
                        <TableHead>By</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(data?.rows ?? []).length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={6} className="text-slate-500">
                            No SMS rows match these filters.
                          </TableCell>
                        </TableRow>
                      ) : (
                        (data?.rows ?? []).map((r) => (
                          <TableRow key={r.id}>
                            <TableCell className="font-mono text-sm">
                              {r.toPhone}
                            </TableCell>
                            <TableCell>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium">
                                {r.status}
                              </span>
                            </TableCell>
                            <TableCell className="max-w-[140px] truncate font-mono text-xs">
                              {r.providerMessageId ?? "—"}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600">
                              {r.sentAt
                                ? new Date(r.sentAt).toLocaleString()
                                : "—"}
                            </TableCell>
                            <TableCell className="text-xs text-slate-600">
                              {r.deliveredAt
                                ? new Date(r.deliveredAt).toLocaleString()
                                : "—"}
                            </TableCell>
                            <TableCell className="text-xs">
                              {r.createdBy?.name ?? "—"}
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </div>

                <div className="pt-2">
                  <DataTablePaginationControls
                    pageIndex={page - 1}
                    pageSize={limit}
                    pageCount={totalPages}
                    totalRows={total}
                    onPageChange={(next) => setPage(next + 1)}
                    showPageSize={false}
                  />
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
