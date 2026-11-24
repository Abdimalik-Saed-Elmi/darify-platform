"use client";

import { LeaseList } from "../_components/List";

export default function ArchivedLeasesPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <LeaseList mode="archived" />
      </div>
    </main>
  );
}
