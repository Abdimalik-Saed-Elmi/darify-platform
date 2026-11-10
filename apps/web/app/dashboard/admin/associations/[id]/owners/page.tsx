"use client";

// Follows: app/dashboard/admin/tenants/page.tsx (catalogue row 3)
import { useParams } from "next/navigation";
import { OwnersList } from "../../_components/OwnersList";

export default function AssociationOwnersPage() {
  const params = useParams();
  const id = params?.id as string;
  return (
    <main className="min-h-screen bg-slate-50/50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <OwnersList associationId={id} />
      </div>
    </main>
  );
}
