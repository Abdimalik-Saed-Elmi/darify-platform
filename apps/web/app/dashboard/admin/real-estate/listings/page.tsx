"use client";

// Follows: app/dashboard/admin/units/page.tsx (catalogue row 19)
import { ListingList } from "./_components/List";

export default function ListingsPage() {
  return (
    <main className="min-h-screen bg-slate-50/50 p-4 md:p-8">
      <div className="mx-auto max-w-7xl">
        <ListingList />
      </div>
    </main>
  );
}
