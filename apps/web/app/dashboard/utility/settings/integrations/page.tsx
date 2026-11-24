import { Suspense } from "react";
import { UtilityIntegrationsPage } from "./_components/UtilityIntegrationsPage";

export default function IntegrationsSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-slate-600">
          Loading integrations…
        </div>
      }
    >
      <UtilityIntegrationsPage />
    </Suspense>
  );
}
