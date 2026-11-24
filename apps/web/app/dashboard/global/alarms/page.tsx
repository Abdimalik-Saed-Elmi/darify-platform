// Follows: docs/ui/DESIGN-SPEC.md (tokens only)
"use client";

import { AlarmFeed } from "@/components/alarms/AlarmFeed";

/**
 * The platform's alarm screen (the owner's ruling B, 14 November 2026): the process-wide catch's
 * own rows — a promise that rejected with nothing waiting for it, or an uncaught exception that
 * ended the process.
 *
 * These carry no Company, deliberately: there is no request context in the API, so the Company of
 * the flow that failed is unknown and none is invented. A Company's own alarms are not shown here.
 */
export default function PlatformAlarmsPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
      <header>
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-[var(--ink-1)]">Platform alarms</h1>
        <p className="mt-1 text-[13px] text-[var(--ink-2)]">
          Faults in the server process itself: a promise that rejected with nothing waiting for it,
          or an exception that ended the process. No Company is named, because none is known.
          Newest first.
        </p>
      </header>
      <AlarmFeed basePath="/api/v1/global/alarms" queryKey="platform-alarms" />
    </main>
  );
}
