"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { TenantPageShell } from "../_components/TenantPageShell";
import { PasswordResetOtpPanel } from "@/app/dashboard/_components/settings/PasswordResetOtpPanel";
import { AuthenticatorAppPanel } from "@/app/dashboard/_components/settings/AuthenticatorAppPanel";

export default function TenantSettingsPage() {
  const { data: session } = useSession();

  return (
    <TenantPageShell maxWidth="max-w-3xl">
      <div className="space-y-6">
        <div>
          <nav className="mb-2 text-sm text-slate-500">
            <Link href="/dashboard/tenant" className="hover:text-slate-900">
              Home
            </Link>
            <span className="mx-2 text-slate-300">/</span>
            <span className="font-medium text-slate-900">Settings</span>
          </nav>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Settings
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Manage your account security with OTP-verified password reset.
          </p>
        </div>

        <PasswordResetOtpPanel accountEmail={session?.user?.email ?? undefined} />
        <AuthenticatorAppPanel />
      </div>
    </TenantPageShell>
  );
}
