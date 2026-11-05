"use client";

import { UnitList } from "./_components/List";

export default function UnitsPage() {
  return (
    <main className="min-h-screen bg-slate-50/50 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <UnitList />
      </div>
    </main>
  );
}
