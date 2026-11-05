"use client";

import Image from "next/image";
import { Building2, Users, Receipt, ShieldCheck } from "lucide-react";

const MODULES = [
  {
    icon: Building2,
    label: "Buildings & units",
    desc: "Portfolio overview",
    status: "Active",
    offset: 0,
  },
  {
    icon: Users,
    label: "Tenant management",
    desc: "Leases & profiles",
    status: "Active",
    offset: 6,
  },
  {
    icon: Receipt,
    label: "Rent collection",
    desc: "Payments & invoices",
    status: "Active",
    offset: 12,
  },
];

const STATS = [
  { value: "24/7", label: "Cloud access" },
  { value: "100%", label: "Secure data" },
  { value: "Multi", label: "Company support" },
];

export function SignInHeroPanel() {
  return (
    <div className="auth-hero-bg relative flex h-full min-h-screen w-full flex-col overflow-hidden p-8 xl:p-12">
      <div className="auth-grid-overlay pointer-events-none absolute inset-0 opacity-40" />

      {/* Ambient orbs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute -right-20 top-0 h-80 w-80 rounded-full bg-orange-500/20 blur-[100px]" />
        <div className="absolute bottom-0 left-0 h-64 w-64 rounded-full bg-orange-600/10 blur-[80px]" />
        <div className="absolute left-12 top-24 h-16 w-16 rotate-12 rounded-2xl border border-white/5 bg-white/5" />
        <div className="absolute right-24 top-1/3 h-10 w-10 rounded-full border border-orange-500/20 bg-orange-500/10" />
        <div className="absolute bottom-40 left-1/3 h-14 w-14 -rotate-6 rounded-xl border border-white/5 bg-white/5" />
      </div>

      {/* Header */}
      <div className="relative z-10 flex items-center gap-4">
        <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-white/20">
          <Image
            src="/sky-logo.png"
            alt="SkyProperty"
            width={56}
            height={56}
            className="h-full w-full object-contain p-2"
            priority
          />
        </div>
        <div>
          <p className="text-lg font-bold tracking-tight text-white">SkyProperty</p>
          <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
            Property Management
          </p>
        </div>
      </div>

      {/* Center card */}
      <div className="relative z-10 flex flex-1 items-center justify-center py-10">
        <div className="w-full max-w-lg">
          <div className="auth-glass-card rounded-2xl p-7 transition-transform duration-500 hover:-translate-y-1">
            <div className="mb-5 flex items-center justify-between">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-orange-600 text-white shadow-lg shadow-orange-500/30">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <span className="rounded-full bg-zinc-900 px-3 py-1 text-[11px] font-semibold text-white">
                Secure portal
              </span>
            </div>

            <div className="mb-5 flex items-center gap-2">
              <h3 className="text-lg font-bold text-zinc-900">Management modules</h3>
            </div>
            <p className="mb-5 text-sm text-zinc-500">
              Everything your team needs to run properties — in one workspace.
            </p>

            <div className="space-y-2.5">
              {MODULES.map(({ icon: Icon, label, desc, status, offset }) => (
                <div
                  key={label}
                  className="group flex items-center gap-3 rounded-xl border border-orange-100 bg-gradient-to-r from-orange-50/80 to-white p-3.5 transition-all hover:border-orange-200 hover:shadow-md hover:shadow-orange-500/5"
                  style={{ marginLeft: offset }}
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-zinc-100 transition-colors group-hover:ring-orange-200">
                    <Icon className="h-4 w-4 text-orange-500" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-zinc-900">{label}</p>
                    <p className="text-xs text-zinc-500">{desc}</p>
                  </div>
                  <span className="shrink-0 text-[11px] font-bold text-orange-600">{status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="relative z-10 space-y-6">
        <div>
          <h2 className="text-2xl font-bold leading-tight text-white xl:text-[1.75rem]">
            Everything you need to manage properties
          </h2>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-zinc-400">
            From tenant onboarding to rent collection and maintenance — built for landlords,
            agencies, and property companies.
          </p>
        </div>

        <div className="flex flex-wrap gap-6 border-t border-white/10 pt-6">
          {STATS.map(({ value, label }) => (
            <div key={label}>
              <p className="text-xl font-bold text-orange-400">{value}</p>
              <p className="text-xs font-medium text-zinc-500">{label}</p>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <span className="h-1 w-10 rounded-full bg-orange-500" />
          <span className="h-1 w-1.5 rounded-full bg-zinc-600" />
          <span className="h-1 w-1.5 rounded-full bg-zinc-600" />
          <span className="h-1 w-1.5 rounded-full bg-zinc-600" />
        </div>
      </div>
    </div>
  );
}
