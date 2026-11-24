// Follows: docs/ui/DESIGN-SPEC.md (tokens only)
"use client";

import { AlarmFeed } from "@/components/alarms/AlarmFeed";

/**
 * The Company's alarm screen (the owner's ruling B, 14 November 2026). The second half of
 * "raise an alert, not swallow quietly": the books have been writing these rows for weeks and
 * nothing read them.
 *
 * This screen shows this Company's alarms only. It has no Company selector and no query
 * parameter for one: the server reads the Company from the session.
 */
export default function AdminAlarmsPage() {
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-4 md:p-8">
      <header>
        <h1 className="text-[20px] font-semibold tracking-[-0.01em] text-[var(--ink-1)]">Alarms</h1>
        <p className="mt-1 text-[13px] text-[var(--ink-2)]">
          Something that failed quietly while the work it belonged to carried on — a posting that
          did not reach the books, a payment the provider approved but the system did not record.
          Newest first.
        </p>
      </header>
      <AlarmFeed basePath="/api/v1/admin/alarms" queryKey="admin-alarms" />
    </main>
  );
}
