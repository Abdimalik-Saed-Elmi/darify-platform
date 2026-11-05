import { Suspense } from "react";
import { BillForm } from "@/app/dashboard/utility/_components/bills/BillForm";

export default function NewUtilityBillPage() {
  return (
    <Suspense fallback={null}>
      <BillForm />
    </Suspense>
  );
}
