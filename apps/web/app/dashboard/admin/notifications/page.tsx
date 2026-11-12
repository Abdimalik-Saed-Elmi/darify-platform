"use client";

import Link from "@/lib/portal-link";
import { ListChecks, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePortal } from "@/lib/portal";
import { SmsAnalyticsStrip } from "./_components/SmsAnalyticsStrip";

export default function SmsOverviewPage() {
  // Round 10 H2 (b): the manager's SMS section is read-only; /manager/sms has no send route.
  const { kind } = usePortal();
  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #e0e7ff 0%, #f8fafc 28%, #faf5ff 100%)",
      }}
    >
      <div className="mx-auto max-w-7xl space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">SMS</h1>
            <p className="text-sm text-slate-600">
              Send bulk SMS Messages to tenants, owners and staff, and review
              delivery.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" asChild className="gap-2">
              <Link href="/dashboard/admin/notifications/sms-logs">
                <ListChecks className="h-4 w-4" />
                SMS logs
              </Link>
            </Button>
            {kind !== "manager" ? (
              <Button asChild className="gap-2">
                <Link href="/dashboard/admin/notifications/send-sms">
                  <Send className="h-4 w-4" />
                  Send SMS
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
        <SmsAnalyticsStrip />
      </div>
    </main>
  );
}
