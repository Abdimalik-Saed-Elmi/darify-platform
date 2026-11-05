"use client";

import { RecordReadingsSheet } from "../_components/RecordReadingsSheet";

export default function RecordUtilityReadingsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <RecordReadingsSheet />
      </div>
    </main>
  );
}
