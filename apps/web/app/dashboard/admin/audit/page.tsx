"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTablePaginationControls } from "@/components/ui/data-table-pagination";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Activity,
  CalendarClock,
  Database,
  RefreshCw,
  Search,
  Shield,
} from "lucide-react";
import { format } from "date-fns";

type AuditLog = {
  id: string;
  action: string;
  entityType: string;
  description?: string | null;
  entityId?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  timestamp: string;
};

type AuditStats = {
  totalLogs: number;
  recentActivity: number;
  actionStats: Array<{ action: string; count: number }>;
  entityTypeStats: Array<{ entityType: string; count: number }>;
};

type AuditListResult = {
  data: AuditLog[];
  pagination?: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
  };
};

const ACTION_OPTIONS = ["ALL", "CREATE", "UPDATE", "DELETE", "LOGIN", "LOGOUT"];

export default function AdminAuditPage() {
  const [page, setPage] = useState(1);
  const [action, setAction] = useState("ALL");
  const [entityType, setEntityType] = useState("ALL");
  const [search, setSearch] = useState("");

  const listParams = useMemo(() => {
    const params = new URLSearchParams();
    params.set("page", String(page));
    params.set("limit", "20");
    if (action !== "ALL") params.set("action", action);
    if (entityType !== "ALL") params.set("entityType", entityType);
    if (search.trim()) params.set("search", search.trim());
    return params.toString();
  }, [action, entityType, page, search]);

  const {
    data: logsResponse,
    isLoading: logsLoading,
    refetch: refetchLogs,
  } = useQuery({
    queryKey: ["admin-audit-logs", listParams],
    queryFn: async () => {
      const result = await apiFetch<AuditListResult>(`/api/v1/admin/audit-logs?${listParams}`);
      if (!result.success) throw new Error(result.error || "Failed to fetch audit logs");
      return result;
    },
  });

  const { data: statsData } = useQuery({
    queryKey: ["admin-audit-stats"],
    queryFn: async () => {
      const result = await apiFetch<AuditStats>("/api/v1/admin/audit-logs/stats");
      if (!result.success) throw new Error(result.error || "Failed to fetch audit stats");
      return result.data;
    },
  });

  const logs = logsResponse?.data?.data || [];
  const pagination = logsResponse?.data?.pagination;

  const entityTypeOptions = useMemo(() => {
    const keys = statsData?.entityTypeStats.map((s) => s.entityType) || [];
    return ["ALL", ...keys];
  }, [statsData]);

  return (
    <main className="space-y-6 p-4 md:p-8">
      <div className="rounded-3xl border border-orange-200/60 bg-gradient-to-br from-orange-600 via-orange-700 to-zinc-900 p-6 text-white shadow-xl md:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.2em] text-white/70">
              Security And Compliance
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight">Admin Audit Logs</h1>
            <p className="mt-2 text-sm text-white/85">
              Monitor company-level actions and maintain a complete operational trail.
            </p>
          </div>
          <Button
            onClick={() => refetchLogs()}
            variant="secondary"
            className="rounded-full bg-white/95 text-orange-900 hover:bg-white"
          >
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
        </div>
      </div>

      <section className="grid gap-4 md:grid-cols-3">
        <Card className="rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-slate-600">Total Logs</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <p className="text-3xl font-black text-slate-900">{statsData?.totalLogs ?? 0}</p>
            <Database className="h-5 w-5 text-slate-500" />
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-slate-600">Last 24h Activity</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <p className="text-3xl font-black text-slate-900">{statsData?.recentActivity ?? 0}</p>
            <Activity className="h-5 w-5 text-slate-500" />
          </CardContent>
        </Card>
        <Card className="rounded-2xl">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm text-slate-600">Top Action</CardTitle>
          </CardHeader>
          <CardContent className="flex items-center justify-between">
            <p className="text-xl font-bold text-slate-900">
              {statsData?.actionStats?.[0]?.action || "N/A"}
            </p>
            <Shield className="h-5 w-5 text-slate-500" />
          </CardContent>
        </Card>
      </section>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base font-bold text-slate-900">Filters</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-4">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input
              value={search}
              onChange={(e) => {
                setPage(1);
                setSearch(e.target.value);
              }}
              placeholder="Search by description, user, email, entity id..."
              className="pl-9"
            />
          </div>
          <Select
            value={action}
            onValueChange={(value) => {
              setPage(1);
              setAction(value);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Action" />
            </SelectTrigger>
            <SelectContent>
              {ACTION_OPTIONS.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={entityType}
            onValueChange={(value) => {
              setPage(1);
              setEntityType(value);
            }}
          >
            <SelectTrigger>
              <SelectValue placeholder="Entity type" />
            </SelectTrigger>
            <SelectContent>
              {entityTypeOptions.map((item) => (
                <SelectItem key={item} value={item}>
                  {item}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>

      <Card className="rounded-2xl">
        <CardHeader>
          <CardTitle className="text-base font-bold text-slate-900">Activity Feed</CardTitle>
        </CardHeader>
        <CardContent>
          {logsLoading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading audit logs...</p>
          ) : logs.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">No audit logs found for current filters.</p>
          ) : (
            <div className="space-y-3">
              {logs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/50 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-800">
                        {log.action}
                      </span>
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        {log.entityType}
                      </span>
                    </div>
                    <span className="flex items-center gap-1 text-xs text-slate-500">
                      <CalendarClock className="h-3.5 w-3.5" />
                      {format(new Date(log.timestamp), "MMM d, yyyy h:mm a")}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-slate-800">
                    {log.description || "No description provided."}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    <span>
                      User: {log.userName || "System"}
                      {log.userEmail ? ` (${log.userEmail})` : ""}
                    </span>
                    {log.entityId ? <span>Entity ID: {log.entityId}</span> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
          {pagination && pagination.totalPages > 1 && (
            <div className="mt-6 border-t border-slate-200 pt-4">
              <DataTablePaginationControls
                pageIndex={pagination.page - 1}
                pageSize={pagination.limit ?? 20}
                pageCount={pagination.totalPages}
                totalRows={pagination.totalItems}
                onPageChange={(next) => setPage(next + 1)}
                showPageSize={false}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
