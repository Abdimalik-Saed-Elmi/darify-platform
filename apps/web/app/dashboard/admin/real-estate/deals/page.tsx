"use client";

// Follows: app/dashboard/admin/leases/page.tsx (catalogue row 22)

import { DealList } from "./_components/DealList";

export default function DealsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <DealList />
      </div>
    </main>
  );
}
