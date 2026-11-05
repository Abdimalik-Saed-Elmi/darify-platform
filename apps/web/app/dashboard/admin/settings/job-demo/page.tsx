/** TEMP — remove later (job-demo). */
import { Suspense } from "react";
import { JobDemoPage } from "./_components/JobDemoPage";

export default function Page() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-slate-600">
          Loading job demo…
        </div>
      }
    >
      <JobDemoPage />
    </Suspense>
  );
}
