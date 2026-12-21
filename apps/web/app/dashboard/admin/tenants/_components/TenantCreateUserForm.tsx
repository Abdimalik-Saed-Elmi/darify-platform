"use client";

import { useMemo, useState } from "react";
import {
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import {
  tenantDisplayEmail,
  tenantDisplayName,
  tenantDisplayPhone,
} from "@/lib/tenant-display";
import type { TenantDetailData, TenantRow } from "./types";
import { PASSWORD_MIN } from "@/lib/password-rules";

export type TenantCreateUserValues = {
  name: string;
  email: string;
  password: string;
  phone: string;
};

type TenantSource = TenantRow | TenantDetailData;

function generatePassword(length = 12): string {
  const chars =
    "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789!@#$%";
  let out = "";
  const array = new Uint32Array(length);
  crypto.getRandomValues(array);
  for (let i = 0; i < length; i++) {
    out += chars[array[i] % chars.length];
  }
  return out;
}

function profileEmail(tenant: TenantSource): string {
  const email = tenantDisplayEmail(tenant);
  return email === "—" ? "" : email;
}

type Props = {
  tenant: TenantSource;
  submitting: boolean;
  onSubmit: (values: TenantCreateUserValues) => void;
  onCancel: () => void;
};

const baseInput =
  "border-slate-200 bg-white focus-visible:ring-violet-500/30 focus-visible:border-violet-400";

export function TenantCreateUserForm({
  tenant,
  submitting,
  onSubmit,
  onCancel,
}: Props) {
  const defaults = useMemo(
    () => ({
      name: tenantDisplayName(tenant),
      email: profileEmail(tenant),
      phone: tenantDisplayPhone(tenant) ?? "",
    }),
    [tenant],
  );

  const [name, setName] = useState(defaults.name);
  const [email, setEmail] = useState(defaults.email);
  const [phone, setPhone] = useState(defaults.phone);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const fillFromProfile = () => {
    setName(defaults.name);
    setEmail(defaults.email);
    setPhone(defaults.phone);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < PASSWORD_MIN) return;
    onSubmit({
      name: name.trim(),
      email: email.trim(),
      password,
      phone: phone.trim(),
    });
  };

  const passwordOk = password.length >= PASSWORD_MIN;

  return (
    <form onSubmit={handleSubmit} className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-100 bg-gradient-to-r from-violet-50/80 via-indigo-50/60 to-sky-50/80 px-4 py-3">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-violet-600 text-white shadow-sm">
            <RefreshCw className="h-4 w-4" />
          </div>
          <div>
            <p className="text-sm font-semibold text-slate-900">
              One-click profile sync
            </p>
            <p className="text-xs text-slate-500">
              Pull name, email, and phone from the tenant record
            </p>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="border-violet-200 text-violet-800 hover:bg-violet-50"
          onClick={fillFromProfile}
        >
          <Copy className="mr-1.5 h-3.5 w-3.5" />
          Copy from tenant
        </Button>
      </div>

      <div className="space-y-5">
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="portal-name" required>
              Full name
            </Label>
            <Input
              id="portal-name"
              className={baseInput}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              placeholder="Tenant full name"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="portal-email" required>
              Login email
            </Label>
            <Input
              id="portal-email"
              type="email"
              className={baseInput}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="tenant@email.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="portal-phone">Phone</Label>
            <Input
              id="portal-phone"
              className={baseInput}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Optional"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="portal-password" required>
              Temporary password
            </Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 gap-1.5 text-xs text-violet-700 hover:bg-violet-50 hover:text-violet-900"
              onClick={() => {
                const next = generatePassword();
                setPassword(next);
                setShowPassword(true);
              }}
            >
              <RefreshCw className="h-3 w-3" />
              Generate secure
            </Button>
          </div>
          <div className="relative">
            <Input
              id="portal-password"
              type={showPassword ? "text" : "password"}
              className={cn(baseInput, "pr-10")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              minLength={PASSWORD_MIN}
              placeholder={`Minimum ${PASSWORD_MIN} characters`}
            />
            <button
              type="button"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
          <p
            className={cn(
              "text-xs",
              password.length === 0
                ? "text-slate-400"
                : passwordOk
                  ? "text-emerald-600"
                  : "text-amber-600",
            )}
          >
            {password.length === 0
              ? "Share this password securely with the tenant after creation."
              : passwordOk
                ? "Password strength looks good."
                : `${8 - password.length} more character(s) needed.`}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white">
          <ShieldCheck className="h-4 w-4" />
        </div>
        <div className="text-xs text-slate-600">
          <p className="font-medium text-slate-900">Tenant role · Portal access</p>
          <p>
            Account is created with the Tenant role and linked to this profile
            automatically.
          </p>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:justify-end">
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
          disabled={submitting || !passwordOk || !name.trim() || !email.trim()}
          className="bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700"
        >
          <KeyRound className="mr-2 h-4 w-4" />
          {submitting ? "Creating account…" : "Create portal user"}
        </Button>
      </div>
    </form>
  );
}
