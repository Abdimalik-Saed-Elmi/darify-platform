// Follows: app/dashboard/admin/financial/owner-invoices/generate/page.tsx (catalogue row 6)
"use client";

import { Suspense } from "react";

import { RunLevies } from "./_components/RunLevies";

export default function RunLeviesPage() {
  return (
    <main
      className="min-h-screen p-4 md:p-6 lg:p-8"
      style={{
        background:
          "radial-gradient(ellipse 120% 80% at 10% 0%, #e0e7ff 0%, #f5f3ff 22%, #f8fafc 55%, #f1f5f9 100%)",
      }}
    >
      <div className="mx-auto max-w-7xl">
        <Suspense fallback={null}>
          <RunLevies />
        </Suspense>
      </div>
    </main>
  );
}
