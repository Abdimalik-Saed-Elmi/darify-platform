import { Suspense } from "react";
import { EmailTemplatesPage } from "./_components/EmailTemplatesPage";

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-slate-600">
          Loading email templates…
        </div>
      }
    >
      <EmailTemplatesPage />
    </Suspense>
  );
}
