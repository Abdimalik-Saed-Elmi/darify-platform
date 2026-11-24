import { Suspense } from "react";
import { CompanySettingsPage } from "./CompanySettingsPage";

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-slate-600">
          Loading settings…
        </div>
      }
    >
      <CompanySettingsPage />
    </Suspense>
  );
}
