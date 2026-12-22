"use client";

import { ColumnDef, FilterFn } from "@tanstack/react-table";
import { AlertTriangle, Edit, Eye, LockOpen, Mail, Phone, Smartphone, Trash2 } from "lucide-react";
import { useState } from "react";
import Link from "@/lib/portal-link";
import { isLockedLogin, usePortal } from "@/lib/portal";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  ActionIconBtn,
  dataTableActionsColumn,
  dataTableIndexColumn,
  dataTableSelectColumn,
  dataTableUpdatedAtColumn,
  NaCell,
} from "@/components/ui/data-table-cells";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import { adminToast } from "@/lib/admin-toast";
import { invalidateCompanyUserCaches } from "@/lib/admin-query-invalidation";
import {
  USER_ROLE_LABELS,
  userDisplayTenantName,
  type CompanyUserRow,
} from "../types";

export const roleFilterFn: FilterFn<CompanyUserRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  return row.getValue(columnId) === filterValue[0];
};

export const booleanFilterFn: FilterFn<CompanyUserRow> = (row, columnId, filterValue) => {
  if (!filterValue || !Array.isArray(filterValue) || filterValue.length === 0) {
    return true;
  }
  const value = row.getValue(columnId);
  const boolValue = value === true || value === "true";
  const boolFilter = filterValue[0] === "true" || filterValue[0] === true;
  return boolValue === boolFilter;
};

export const filterOptions: Record<string, { label: string; value: string }[]> = {
  role: Object.entries(USER_ROLE_LABELS).map(([value, label]) => ({ value, label })),
  isActive: [
    { label: "Active", value: "true" },
    { label: "Inactive", value: "false" },
  ],
  twoFactorEnabled: [
    { label: "2FA On", value: "true" },
    { label: "2FA Off", value: "false" },
  ],
};

function StatusToggle({ user }: { user: CompanyUserRow }) {
  const queryClient = useQueryClient();
  const locked = isLockedLogin(usePortal(), user.role);
  const mutation = useMutation({
    mutationFn: async (isActive: boolean) => {
      const response = await apiFetch(`/api/v1/admin/users/${user.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      });
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to update status");
      }
      return response.data as CompanyUserRow;
    },
    onSuccess: async (_data, isActive) => {
      adminToast({
        title: isActive ? "User activated" : "User deactivated",
        description: `${user.name} can ${isActive ? "now" : "no longer"} sign in.`,
      });
      await invalidateCompanyUserCaches(queryClient);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Status update failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  return (
    <div className="flex items-center gap-2">
      <Switch
        checked={user.isActive}
        disabled={locked || mutation.isPending}
        onCheckedChange={(checked) => mutation.mutate(checked)}
        aria-label={`Toggle status for ${user.name}`}
      />
      <span
        className={
          user.isActive
            ? "text-xs font-medium text-emerald-700"
            : "text-xs font-medium text-slate-500"
        }
      >
        {user.isActive ? "Active" : "Inactive"}
      </span>
    </div>
  );
}

function TwoFactorToggle({ user }: { user: CompanyUserRow }) {
  const queryClient = useQueryClient();
  const locked = isLockedLogin(usePortal(), user.role);
  const mutation = useMutation({
    mutationFn: async (enabled: boolean) => {
      const response = await apiFetch(
        `/api/v1/admin/users/${user.id}/two-factor`,
        {
          method: "PATCH",
          body: JSON.stringify({ enabled }),
        },
      );
      if (!response.success) {
        throw new Error(
          formatApiError(response.error) || "Failed to update two-factor auth",
        );
      }
      return response.data as CompanyUserRow;
    },
    onSuccess: async (_data, enabled) => {
      adminToast({
        title: enabled ? "2FA enabled" : "2FA disabled",
        description: enabled
          ? `${user.name} will verify with OTP on next sign-in.`
          : `${user.name} no longer requires OTP at sign-in.`,
      });
      await invalidateCompanyUserCaches(queryClient);
    },
    onError: (error: Error) => {
      adminToast({
        title: "2FA update failed",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  return (
    <div className="flex items-center gap-2">
      <Switch
        checked={Boolean(user.twoFactorEnabled)}
        disabled={locked || mutation.isPending}
        onCheckedChange={(checked) => mutation.mutate(checked)}
        aria-label={`Toggle two-factor auth for ${user.name}`}
      />
      <span
        className={
          user.twoFactorEnabled
            ? "text-xs font-medium text-sky-700"
            : "text-xs font-medium text-slate-500"
        }
      >
        {user.twoFactorEnabled ? "Enabled" : "Disabled"}
      </span>
    </div>
  );
}

function userInitials(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase() || "U";
}

function UserAvatar({ user }: { user: CompanyUserRow }) {
  return (
    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-[10px] font-bold text-slate-600">
      {userInitials(user.name)}
    </div>
  );
}

function assignmentLabel(user: CompanyUserRow): string {
  if (user.role === "MANAGER" && user.staffAssignments?.length) {
    return user.staffAssignments
      .map((a) => a.building?.name)
      .filter(Boolean)
      .join(", ");
  }
  if (user.role === "TENANT" && user.tenant) {
    return userDisplayTenantName(user.tenant);
  }
  return "";
}

function UserActions({ user }: { user: CompanyUserRow }) {
  const queryClient = useQueryClient();
  const portal = usePortal();
  const locked = isLockedLogin(portal, user.role);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [showResetAppDialog, setShowResetAppDialog] = useState(false);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch(`/api/v1/admin/users/${user.id}`, {
        method: "DELETE",
      });
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to delete user");
      }
    },
    onSuccess: async () => {
      adminToast({
        title: "User removed",
        description: `${user.name} can no longer sign in.`,
      });
      await invalidateCompanyUserCaches(queryClient);
      setShowDeleteDialog(false);
    },
    onError: (error: Error) => {
      adminToast({
        title: "Cannot remove user",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  // Ends the lock after five wrong passwords (and the count of wrong tries) at once, instead of in 15 minutes.
  const unlockMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch<{ wasLocked: boolean }>(`/api/v1/admin/users/${user.id}/unlock`, { method: "PATCH" });
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to unlock sign-in");
      }
      return response.data;
    },
    onSuccess: (data) => {
      adminToast({
        title: data?.wasLocked ? "Sign-in unlocked" : "Sign-in was not locked",
        description: data?.wasLocked ? `${user.name} can sign in again.` : `${user.name}'s count of wrong passwords is cleared.`,
      });
    },
    onError: (error: Error) => {
      adminToast({ title: "Cannot unlock sign-in", description: error.message, variant: "destructive" });
    },
  });

  // A lost phone: the login's authenticator app is reset and every session of it ends. An administrator then sets up a
  // new app at the next sign-in; anybody else signs in with the password alone until they turn one on again.
  // Only the Company's administrators may (a manager may not), so the manager portal does not offer it.
  const resetAppMutation = useMutation({
    mutationFn: async () => {
      const response = await apiFetch<{ hadApp: boolean }>(`/api/v1/admin/users/${user.id}/reset-app`, { method: "PATCH" });
      if (!response.success) {
        throw new Error(formatApiError(response.error) || "Failed to reset the authenticator app");
      }
      return response.data;
    },
    onSuccess: (data) => {
      adminToast({
        title: data?.hadApp ? "Authenticator app reset" : "No authenticator app to reset",
        description: `${user.name} is signed out everywhere.`,
      });
      setShowResetAppDialog(false);
    },
    onError: (error: Error) => {
      adminToast({ title: "Cannot reset the authenticator app", description: error.message, variant: "destructive" });
    },
  });

  return (
    <>
      <div className="flex items-center justify-end gap-1.5">
        <ActionIconBtn
          href={`/dashboard/admin/users/${user.id}`}
          label="View user"
          icon={Eye}
          className="bg-sky-500 hover:bg-sky-600"
        />
        {!locked && (
          <>
            <ActionIconBtn
              href={`/dashboard/admin/users/${user.id}/edit`}
              label="Edit user"
              icon={Edit}
              className="bg-orange-500 hover:bg-orange-600"
            />
            <ActionIconBtn
              label="Unlock sign-in"
              icon={LockOpen}
              className="bg-emerald-600 hover:bg-emerald-700"
              onClick={() => unlockMutation.mutate()}
            />
            {portal.kind === "admin" && (
              <ActionIconBtn
                label="Reset authenticator app"
                icon={Smartphone}
                className="bg-slate-600 hover:bg-slate-700"
                onClick={() => setShowResetAppDialog(true)}
              />
            )}
            <ActionIconBtn
              label="Delete user"
              icon={Trash2}
              className="bg-red-500 hover:bg-red-600"
              onClick={() => setShowDeleteDialog(true)}
            />
          </>
        )}
      </div>

      <AlertDialog open={showResetAppDialog} onOpenChange={setShowResetAppDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <Smartphone className="h-5 w-5" />
              Reset the authenticator app?
            </AlertDialogTitle>
            <AlertDialogDescription>
              For a lost phone. <strong>{user.name}</strong> is signed out everywhere, and the app and its recovery codes stop
              working. An administrator sets up a new app at the next sign-in.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => resetAppMutation.mutate()} disabled={resetAppMutation.isPending}>
              {resetAppMutation.isPending ? "Resetting…" : "Reset the app"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-red-600" />
              Confirm removal
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm text-slate-600">
                <p>
                  Remove <strong>{user.name}</strong>? They will no longer be able
                  to sign in.
                </p>
                {user.role === "TENANT" && user.tenant && (
                  <p className="text-slate-500">
                    The linked tenant profile will be unlinked but kept on record.
                  </p>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
              className="bg-red-600 hover:bg-red-700"
            >
              {deleteMutation.isPending ? "Removing…" : "Remove user"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export const columns: ColumnDef<CompanyUserRow>[] = [
  dataTableSelectColumn<CompanyUserRow>(),
  dataTableIndexColumn<CompanyUserRow>(),
  {
    id: "name",
    accessorFn: (row) => row.name,
    header: "Name",
    cell: ({ row }) => (
      <Link
        href={`/dashboard/admin/users/${row.original.id}`}
        className="flex min-w-0 items-center gap-2.5"
      >
        <UserAvatar user={row.original} />
        <span className="truncate text-sm font-semibold text-slate-900 hover:text-sky-700 hover:underline">
          {row.original.name}
        </span>
      </Link>
    ),
  },
  {
    id: "email",
    header: "Email",
    cell: ({ row }) => (
      <span className="inline-flex max-w-[200px] items-center gap-1.5 truncate text-sm text-slate-700">
        <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
        <span className="truncate">{row.original.email}</span>
      </span>
    ),
  },
  {
    accessorKey: "role",
    header: "Role",
    filterFn: roleFilterFn,
    cell: ({ row }) => (
      <span className="inline-flex rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
        {USER_ROLE_LABELS[row.original.role] ?? row.original.role}
      </span>
    ),
  },
  {
    id: "assignment",
    header: "Assignment",
    cell: ({ row }) => {
      const label = assignmentLabel(row.original);
      if (!label) return <NaCell value={null} />;
      if (row.original.role === "TENANT" && row.original.tenant) {
        return (
          <Link
            href={`/dashboard/admin/tenants/${row.original.tenant.id}`}
            className="max-w-[200px] truncate text-sm text-violet-700 hover:underline"
          >
            {label}
          </Link>
        );
      }
      return <span className="max-w-[200px] truncate text-sm text-slate-700">{label}</span>;
    },
  },
  {
    id: "phone",
    header: "Phone",
    cell: ({ row }) => {
      const p = row.original.phone?.trim();
      return p ? (
        <span className="inline-flex items-center gap-1.5 text-sm text-slate-700">
          <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          {p}
        </span>
      ) : (
        <NaCell value={null} />
      );
    },
  },
  {
    accessorKey: "isActive",
    header: "Status",
    filterFn: booleanFilterFn,
    cell: ({ row }) => <StatusToggle user={row.original} />,
  },
  {
    accessorKey: "twoFactorEnabled",
    header: "Two Factor Auth",
    filterFn: booleanFilterFn,
    cell: ({ row }) => <TwoFactorToggle user={row.original} />,
  },
  dataTableUpdatedAtColumn<CompanyUserRow>(),
  dataTableActionsColumn<CompanyUserRow>((user) => <UserActions user={user} />),
];
