import { Suspense } from "react";
import { PdfSettingsPage } from "./_components/PdfSettingsPage";

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-slate-600">
          Loading PDF settings…
        </div>
      }
    >
      <PdfSettingsPage />
    </Suspense>
  );
}
