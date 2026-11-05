"use client";

import { Suspense } from "react";
import { LeaseEditClient } from "../../_components/LeaseEditClient";

function LeaseManageFallback() {
  return (
    <div className="mx-auto max-w-6xl p-4 md:p-8">
      <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
      <div className="mt-6 h-64 animate-pulse rounded-xl bg-slate-100" />
    </div>
  );
}

export default function LeaseManagePage() {
  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #dbeafe 0%, #f8fafc 28%, #fefce8 100%)",
      }}
    >
      <Suspense fallback={<LeaseManageFallback />}>
        <LeaseEditClient />
      </Suspense>
    </main>
  );
}
