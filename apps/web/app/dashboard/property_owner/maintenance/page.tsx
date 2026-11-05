"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Input } from "@/components/ui/input";
import { useState } from "react";
import { formatApiError } from "@/lib/format-api-error";

type MaintenanceRow = {
  id: string;
  title: string;
  status: string;
  priority: string;
  createdAt: string;
  unit?: { unitNumber: string } | null;
};

export default function PropertyOwnerMaintenancePage() {
  const [search, setSearch] = useState("");

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["property-owner-maintenance", search],
    queryFn: async () => {
      const q = search.trim()
        ? `?search=${encodeURIComponent(search.trim())}`
        : "";
      const res = await apiFetch<MaintenanceRow[]>(
        `/api/v1/property-owner/maintenance-requests${q}`,
      );
      if (!res.success || !res.data) {
        throw new Error(
          formatApiError(res.error) || "Failed to load maintenance",
        );
      }
      return res.data;
    },
  });

  return (
    <div className="space-y-6 p-4 md:p-8">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-sm font-medium text-slate-500">Maintenance</p>
          <h1 className="text-2xl font-black text-slate-900">My requests</h1>
          <p className="mt-1 text-sm text-slate-600">
            Requests for your units and any you reported.
          </p>
        </div>
        <Input
          placeholder="Search…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="max-w-sm"
        />
      </div>

      {isLoading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : isError ? (
        <p className="text-red-600">
          {(error as Error).message || "Could not load requests"}
        </p>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Title</TableHead>
                <TableHead>Unit</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Priority</TableHead>
                <TableHead>Created</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-slate-500">
                    No maintenance requests.
                  </TableCell>
                </TableRow>
              ) : (
                (data ?? []).map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Link
                        href={`/dashboard/property_owner/maintenance/${row.id}`}
                        className="font-medium text-indigo-600 hover:underline"
                      >
                        {row.title}
                      </Link>
                    </TableCell>
                    <TableCell>{row.unit?.unitNumber ?? "—"}</TableCell>
                    <TableCell>{row.status.replace("_", " ")}</TableCell>
                    <TableCell>{row.priority}</TableCell>
                    <TableCell className="whitespace-nowrap text-sm text-slate-600">
                      {new Date(row.createdAt).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  );
}
