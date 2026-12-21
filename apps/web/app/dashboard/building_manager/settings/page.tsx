"use client";

import { useSession } from "next-auth/react";
import { KeyRound } from "lucide-react";
import { PasswordResetOtpPanel } from "@/app/dashboard/_components/settings/PasswordResetOtpPanel";
import { AuthenticatorAppPanel } from "@/app/dashboard/_components/settings/AuthenticatorAppPanel";

export default function BuildingManagerSettingsPage() {
  const { data: session } = useSession();

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            Settings
          </h1>
          <p className="mt-1 max-w-xl text-sm text-slate-500">
            Change your password with a verification code. Company-wide settings
            are managed by admins.
          </p>
        </div>

        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <header className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50">
              <KeyRound className="h-4 w-4 text-emerald-700" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Password reset
              </h2>
              <p className="text-xs text-slate-500">
                OTP-verified password change
              </p>
            </div>
          </header>
          <div className="p-5">
            <PasswordResetOtpPanel
              accountEmail={session?.user?.email ?? undefined}
            />
          </div>
        </section>
        <AuthenticatorAppPanel />
      </div>
    </main>
  );
}
