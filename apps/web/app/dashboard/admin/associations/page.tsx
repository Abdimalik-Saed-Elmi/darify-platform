"use client";

// Follows: app/dashboard/admin/buildings/page.tsx (catalogue row 1)
import { AssociationList } from "./_components/List";

export default function AssociationsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <AssociationList />
      </div>
    </main>
  );
}
