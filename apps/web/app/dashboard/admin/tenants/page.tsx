"use client";

import { TenantList } from "./_components/List";

export default function TenantsPage() {
  return (
    <main className="min-h-screen bg-slate-50/50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <TenantList />
      </div>
    </main>
  );
}
