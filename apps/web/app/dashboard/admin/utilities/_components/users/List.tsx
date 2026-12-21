"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, PlusIcon, Users } from "lucide-react";
import { DataTable } from "@/components/ui/data-table";
import { DataTableSkeleton } from "@/components/ui/data-table-skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import {
  UTILITY_TYPE_BADGE,
  type AssignableUtilityUser,
  type UtilityCompanyRow,
  type UtilityUserRow,
} from "../types";
import { filterOptions, getUtilityUserColumns } from "./Column";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "@/lib/password-rules";

type Props = { companyId: string };

export function UtilityUserList({ companyId }: Props) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<UtilityUserRow | null>(null);
  const [userMode, setUserMode] = useState<"new" | "existing">("new");
  const [assignExistingUserId, setAssignExistingUserId] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [phone, setPhone] = useState("");
  const [loginEnabled, setLoginEnabled] = useState(true);

  const { data: company, isLoading: companyLoading, error: companyError } = useQuery({
    queryKey: ["utility-company", companyId],
    queryFn: async () => {
      const res = await apiFetch<UtilityCompanyRow>(
        `/api/v1/admin/utility-companies/${companyId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
  });

  const { data: rows = [], isLoading, error } = useQuery({
    queryKey: ["utility-company-users", companyId],
    queryFn: async () => {
      const res = await apiFetch<UtilityUserRow[]>(
        `/api/v1/admin/utility-companies/${companyId}/users`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
  });

  const { data: assignableUsers = [] } = useQuery({
    queryKey: ["utility-assignable-users", companyId],
    enabled: open && !editing && userMode === "existing",
    queryFn: async () => {
      const res = await apiFetch<AssignableUtilityUser[]>(
        `/api/v1/admin/utility-companies/assignable-users?excludeUtilityCompanyId=${companyId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });

  const resetForm = () => {
    setEditing(null);
    setUserMode("new");
    setAssignExistingUserId("");
    setName("");
    setEmail("");
    setPassword("");
    setPhone("");
    setLoginEnabled(true);
  };

  const openCreate = () => {
    resetForm();
    setOpen(true);
  };

  const openEdit = (user: UtilityUserRow) => {
    setEditing(user);
    setName(user.name);
    setEmail(user.email);
    setPassword("");
    setPhone(user.phone ?? "");
    setLoginEnabled(user.loginEnabled);
    setOpen(true);
  };

  const columns = useMemo(() => getUtilityUserColumns(companyId, openEdit), [companyId]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!editing && userMode === "existing") {
        if (!assignExistingUserId) {
          throw new Error("Select an existing service provider admin");
        }
        const res = await apiFetch(
          `/api/v1/admin/utility-companies/${companyId}/users`,
          {
            method: "POST",
            body: JSON.stringify({ assignExistingUserId }),
          },
        );
        if (!res.success) throw new Error(formatApiError(res.error));
        return;
      }

      if (!name.trim() || !email.trim()) throw new Error("Name and email are required");
      if (!editing && password.length < PASSWORD_MIN) {
        throw new Error(PASSWORD_TOO_SHORT);
      }
      if (editing && password && password.length < PASSWORD_MIN) {
        throw new Error(PASSWORD_TOO_SHORT);
      }

      const body: Record<string, unknown> = {
        name: name.trim(),
        email: email.trim(),
        phone: phone.trim() || null,
        loginEnabled,
      };
      if (password) body.password = password;

      const res = editing
        ? await apiFetch(`/api/v1/admin/utility-companies/${companyId}/users/${editing.id}`, {
            method: "PUT",
            body: JSON.stringify(body),
          })
        : await apiFetch(`/api/v1/admin/utility-companies/${companyId}/users`, {
            method: "POST",
            body: JSON.stringify({
              ...body,
              password,
            }),
          });

      if (!res.success) throw new Error(formatApiError(res.error));
    },
    onSuccess: async () => {
      adminToast({
        title: editing
          ? "User updated"
          : userMode === "existing"
            ? "User assigned"
            : "User created",
      });
      await queryClient.invalidateQueries({ queryKey: ["utility-company-users", companyId] });
      await queryClient.invalidateQueries({ queryKey: ["utility-companies"] });
      await queryClient.invalidateQueries({ queryKey: ["utility-assignable-users"] });
      setOpen(false);
      resetForm();
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed",
        variant: "destructive",
      }),
  });

  if (companyLoading) {
    return (
      <div className="p-6">
        <DataTableSkeleton />
      </div>
    );
  }

  if (companyError || !company) {
    return (
      <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        {companyError instanceof Error ? companyError.message : "Service provider not found"}
      </div>
    );
  }

  const badge = UTILITY_TYPE_BADGE[company.type];
  const loginOnCount = rows.filter((r) => r.loginEnabled).length;

  return (
    <div className="space-y-6">
      <Link
        href={`/dashboard/admin/utilities/${companyId}`}
        className="inline-flex items-center text-sm text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="mr-2 h-4 w-4" /> Back to company profile
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">{company.name}</h1>
            <span
              className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${badge.className}`}
            >
              {badge.label}
            </span>
          </div>
          <p className="mt-1 text-sm text-slate-500">
            Manage login accounts for this service provider&apos;s staff.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex shrink-0 items-center justify-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-all hover:bg-slate-800"
        >
          <PlusIcon className="mr-2 h-4 w-4" />
          Add User
        </button>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-linear-to-r from-indigo-50 to-violet-50 px-4 py-3">
          <p className="text-sm text-slate-600">
            <span className="font-semibold text-slate-900">{rows.length}</span> user
            {rows.length === 1 ? "" : "s"}
            <span className="mx-2 text-slate-300">·</span>
            <span className="font-semibold text-slate-900">{loginOnCount}</span> with login on
          </p>
        </div>
        {error ? (
          <div className="p-4 text-sm text-red-700">{(error as Error).message}</div>
        ) : isLoading ? (
          <div className="p-6">
            <DataTableSkeleton />
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-20 text-center">
            <Users className="mb-4 h-12 w-12 text-indigo-400" />
            <h2 className="text-base font-semibold text-slate-900">No users yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              Create the first login account for this service provider.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="mt-5 inline-flex items-center rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white hover:bg-slate-800"
            >
              <PlusIcon className="mr-2 h-4 w-4" />
              Add first user
            </button>
          </div>
        ) : (
          <DataTable
            columns={columns}
            data={rows}
            searchColumn="name"
            filterColumn="loginEnabled"
            filterOptions={filterOptions}
            filterTitle="Login"
            variant="clean"
          />
        )}
      </div>

      <Dialog
        open={open}
        onOpenChange={(v) => {
          setOpen(v);
          if (!v) resetForm();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing
                ? "Edit service provider user"
                : userMode === "existing"
                  ? "Assign existing admin"
                  : "New service provider user"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            {!editing ? (
              <div className="grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setUserMode("new")}
                  className={`rounded-md px-3 py-2 text-sm font-medium ${
                    userMode === "new"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  New user
                </button>
                <button
                  type="button"
                  onClick={() => setUserMode("existing")}
                  className={`rounded-md px-3 py-2 text-sm font-medium ${
                    userMode === "existing"
                      ? "bg-white text-slate-900 shadow-sm"
                      : "text-slate-600"
                  }`}
                >
                  Existing admin
                </button>
              </div>
            ) : null}

            {!editing && userMode === "existing" ? (
              <div className="space-y-1.5">
                <Label>
                  Service provider admin <span className="text-red-500">*</span>
                </Label>
                <Select
                  value={assignExistingUserId}
                  onValueChange={setAssignExistingUserId}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select an admin from another service provider" />
                  </SelectTrigger>
                  <SelectContent>
                    {assignableUsers.length === 0 ? (
                      <SelectItem value="__none" disabled>
                        No other service provider admins available
                      </SelectItem>
                    ) : (
                      assignableUsers.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name} ({u.email})
                          {u.primaryCompany ? ` — ${u.primaryCompany.name}` : ""}
                        </SelectItem>
                      ))
                    )}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <>
            <div className="space-y-1.5">
              <Label>
                Name <span className="text-red-500">*</span>
              </Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>
                Email <span className="text-red-500">*</span>
              </Label>
              <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>{editing ? "New password" : "Password *"}</Label>
              <Input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={editing ? "Leave blank to keep current" : ""}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Phone</Label>
              <Input value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <p className="text-sm font-medium text-slate-900">Login Access</p>
                <p className="text-xs text-slate-500">Allow this user to sign in</p>
              </div>
              <Switch checked={loginEnabled} onCheckedChange={setLoginEnabled} />
            </div>
              </>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button
                className="bg-slate-900 hover:bg-slate-800"
                disabled={
                  saveMutation.isPending ||
                  (!editing &&
                    userMode === "existing" &&
                    !assignExistingUserId) ||
                  ((editing || userMode === "new") &&
                    (!name.trim() || !email.trim()))
                }
                onClick={() => saveMutation.mutate()}
              >
                Save
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
