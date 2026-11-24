import { Suspense } from "react";
import { BillList } from "@/app/dashboard/utility/_components/bills/List";

export default function UtilityBillsPage() {
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">
        <Suspense fallback={null}>
          <BillList />
        </Suspense>
      </div>
    </main>
  );
}
