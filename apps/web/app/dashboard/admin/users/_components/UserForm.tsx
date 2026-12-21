"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { Building2, KeyRound, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { tenantDisplayName } from "@/lib/tenant-display";
import type { Building } from "../../buildings/_components/types";
import type { TenantRow } from "../../tenants/_components/types";
import { userDisplayTenantName, type CompanyUserRow } from "../types";
import { usePortal } from "@/lib/portal";
import { PASSWORD_MIN, PASSWORD_TOO_SHORT } from "@/lib/password-rules";

const baseInput =
  "border-slate-200 bg-white focus-visible:ring-slate-900/10 focus-visible:border-slate-400";

export type UserFormValues = {
  name: string;
  email: string;
  password: string;
  role: string;
  assignments: string[];
  tenantId: string;
  phone: string;
  isActive: boolean;
  twoFactorEnabled: boolean;
};

function initialAssignments(user: CompanyUserRow | null | undefined): string[] {
  if (!user?.staffAssignments?.length) return [];
  return [...new Set(user.staffAssignments.map((a) => a.buildingId))];
}

function selectableTenants(
  tenants: TenantRow[],
  currentUserId?: string,
): TenantRow[] {
  return tenants.filter((t) => !t.userId || t.userId === currentUserId);
}

type Props = {
  mode: "create" | "edit";
  buildings: Building[];
  tenants: TenantRow[];
  initialUser?: CompanyUserRow | null;
  submitting: boolean;
  onSubmit: (values: UserFormValues) => void;
  onCancel: () => void;
};

export function UserForm({
  mode,
  buildings,
  tenants,
  initialUser,
  submitting,
  onSubmit,
  onCancel,
}: Props) {
  const { userRoles } = usePortal();
  const allowedRoleValues = userRoles.map((r) => r.value);
  const [name, setName] = useState(initialUser?.name ?? "");
  const [email, setEmail] = useState(initialUser?.email ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState(() => {
    const fallback = allowedRoleValues.includes("MANAGER") ? "MANAGER" : (allowedRoleValues[0] ?? "MANAGER");
    const initial = initialUser?.role ?? fallback;
    return allowedRoleValues.includes(initial) ? initial : fallback;
  });
  const [assignments, setAssignments] = useState<string[]>(() =>
    initialAssignments(initialUser),
  );
  const [tenantId, setTenantId] = useState(initialUser?.tenant?.id ?? "");
  const [phone, setPhone] = useState(initialUser?.phone ?? "");
  const [isActive, setIsActive] = useState(initialUser?.isActive ?? true);
  const [twoFactorEnabled, setTwoFactorEnabled] = useState(
    initialUser?.twoFactorEnabled ?? false,
  );

  useEffect(() => {
    if (!initialUser) return;
    setName(initialUser.name);
    setEmail(initialUser.email);
    setRole(initialUser.role);
    setAssignments(initialAssignments(initialUser));
    setTenantId(initialUser.tenant?.id ?? "");
    setPhone(initialUser.phone ?? "");
    setIsActive(initialUser.isActive);
    setTwoFactorEnabled(Boolean(initialUser.twoFactorEnabled));
  }, [initialUser]);

  const isManager = role === "MANAGER";
  const isTenantRole = role === "TENANT";

  const tenantOptions = useMemo(
    () => selectableTenants(tenants, initialUser?.id),
    [tenants, initialUser?.id],
  );

  const toggleBuilding = (id: string, checked: boolean) => {
    setAssignments((prev) =>
      checked ? [...prev, id] : prev.filter((x) => x !== id),
    );
  };

  const buildingsBlockingSubmit = isManager && !buildings.length;
  const managerAssignmentsOk =
    !isManager || assignments.filter(Boolean).length > 0;
  const tenantAssignmentOk = !isTenantRole || !!tenantId.trim();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "edit" && password.length > 0 && password.length < PASSWORD_MIN) return;
    onSubmit({
      name: name.trim(),
      email: email.trim(),
      password,
      role,
      assignments: isManager ? assignments : [],
      tenantId: isTenantRole ? tenantId.trim() : "",
      phone: phone.trim(),
      isActive,
      twoFactorEnabled,
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white">
            <User className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Profile</h2>
            <p className="text-xs text-slate-500">Name, email, and contact</p>
          </div>
        </header>
        <div className="grid gap-5 p-5 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="name" required>
              Full name
            </Label>
            <Input
              id="name"
              className={baseInput}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              minLength={2}
              autoComplete="name"
            />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="email" required>
              Email
            </Label>
            <Input
              id="email"
              type="email"
              className={baseInput}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="email"
            />
          </div>
          {mode === "create" ? (
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="password" required>
                Temporary password
              </Label>
              <Input
                id="password"
                type="password"
                className={baseInput}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={PASSWORD_MIN}
                autoComplete="new-password"
              />
              <p className="text-xs text-slate-500">
                At least {PASSWORD_MIN} characters. Share securely with the user.
              </p>
            </div>
          ) : (
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="password">New password (optional)</Label>
              <Input
                id="password"
                type="password"
                className={baseInput}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="Leave blank to keep current password"
              />
              {password.length > 0 && password.length < PASSWORD_MIN && (
                <p className="text-xs text-amber-700">
                  {PASSWORD_TOO_SHORT}.
                </p>
              )}
            </div>
          )}
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="phone">Phone</Label>
            <Input
              id="phone"
              className={baseInput}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              autoComplete="tel"
              placeholder="Optional"
            />
          </div>
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-center gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white">
            <KeyRound className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Access & role</h2>
            <p className="text-xs text-slate-500">
              Role determines permissions and required assignments
            </p>
          </div>
        </header>
        <div className="space-y-5 p-5">
          <div className="space-y-2">
            <Label required>Role</Label>
            <Select
              value={role}
              onValueChange={(v) => {
                setRole(v);
                if (v !== "MANAGER") setAssignments([]);
                if (v !== "TENANT") setTenantId("");
              }}
            >
              <SelectTrigger className={baseInput}>
                <SelectValue placeholder="Role" />
              </SelectTrigger>
              <SelectContent>
                {userRoles.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-slate-500">
              {role === "MANAGER" &&
                "Managers must be assigned to at least one building."}
              {role === "TENANT" &&
                "Tenant users must be linked to an existing tenant profile."}
              {role === "ADMIN" && "Full company administration access."}
              {role === "PROPERTY_OWNER" && "Owner-level portfolio access."}
            </p>
          </div>

          {isManager && (
            <div className="space-y-2">
              <Label required className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-slate-500" />
                Assigned buildings
              </Label>
              <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/80 p-3">
                {!buildings.length ? (
                  <p className="text-xs text-amber-700">
                    Add a building first, then assign this manager.{" "}
                    <Link
                      href="/dashboard/admin/buildings/new"
                      className="font-medium underline"
                    >
                      Create building
                    </Link>
                  </p>
                ) : (
                  buildings.map((b) => (
                    <label
                      key={b.id}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-white"
                    >
                      <Checkbox
                        checked={assignments.includes(b.id)}
                        onCheckedChange={(c) => toggleBuilding(b.id, Boolean(c))}
                      />
                      <span>{b.name}</span>
                    </label>
                  ))
                )}
              </div>
              {!managerAssignmentsOk && (
                <p className="text-xs text-amber-700">
                  Select at least one building for a manager.
                </p>
              )}
            </div>
          )}

          {isTenantRole && (
            <div className="space-y-2">
              <Label required className="flex items-center gap-2">
                <User className="h-4 w-4 text-violet-600" />
                Linked tenant profile
              </Label>
              <SearchableSelect
                value={tenantId}
                onValueChange={setTenantId}
                placeholder="Select tenant profile…"
                searchPlaceholder="Search tenants…"
                emptyText="No unlinked tenants available"
                className={cn(baseInput, "w-full")}
                options={tenantOptions.map((t) => ({
                  value: t.id,
                  label: t.contactEmail
                    ? `${tenantDisplayName(t)} · ${t.contactEmail}`
                    : tenantDisplayName(t),
                  keywords: t.contactEmail ?? "",
                }))}
              />
              {!tenantAssignmentOk && (
                <p className="text-xs text-amber-700">
                  Select a tenant profile for portal access.{" "}
                  <Link
                    href="/dashboard/admin/tenants/new"
                    className="font-medium underline"
                  >
                    Register tenant
                  </Link>{" "}
                  or{" "}
                  <Link href="/dashboard/admin/tenants" className="font-medium underline">
                    view tenants
                  </Link>
                  .
                </p>
              )}
              {initialUser?.tenant && tenantId === initialUser.tenant.id && (
                <p className="text-xs text-slate-500">
                  Currently linked to{" "}
                  <span className="font-medium text-slate-700">
                    {userDisplayTenantName(initialUser.tenant)}
                  </span>
                </p>
              )}
            </div>
          )}

          {mode === "edit" && (
            <>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <Label htmlFor="active">Active account</Label>
                  <p className="text-xs text-slate-500">
                    Inactive users cannot sign in.
                  </p>
                </div>
                <Switch
                  id="active"
                  checked={isActive}
                  onCheckedChange={setIsActive}
                />
              </div>
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
                <div>
                  <Label htmlFor="two-factor">Two-factor authentication</Label>
                  <p className="text-xs text-slate-500">
                    Require OTP via email or WhatsApp at sign-in. Configure
                    integrations first.
                  </p>
                </div>
                <Switch
                  id="two-factor"
                  checked={twoFactorEnabled}
                  onCheckedChange={setTwoFactorEnabled}
                />
              </div>
            </>
          )}
        </div>
      </section>

      <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="outline"
          className="border-slate-200"
          onClick={onCancel}
          disabled={submitting}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className="bg-slate-900 hover:bg-slate-800"
          disabled={
            submitting ||
            buildingsBlockingSubmit ||
            !managerAssignmentsOk ||
            !tenantAssignmentOk ||
            (mode === "edit" && password.length > 0 && password.length < PASSWORD_MIN)
          }
        >
          {submitting
            ? "Saving…"
            : mode === "create"
              ? "Create user"
              : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
