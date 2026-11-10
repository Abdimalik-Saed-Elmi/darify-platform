"use client";

// Follows: app/dashboard/admin/buildings/page.tsx (the thin wrapper around a List; catalogue row 18)

import { useParams } from "next/navigation";
import { LevyRegister } from "../_components/LevyRegister";

export default function LevyRegisterPage() {
  const params = useParams();
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <LevyRegister associationId={params?.id as string} />
      </div>
    </main>
  );
}
