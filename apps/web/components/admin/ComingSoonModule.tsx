import Link from "next/link";
import { Button } from "@/components/ui/button";

export function ComingSoonModule({ title }: { title: string }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6 p-6">
      <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
        <p className="mt-4 text-slate-600">
          This module will connect to the API in a later phase. Navigation is in place so the
          property-management structure stays consistent.
        </p>
        <Button asChild className="mt-6" variant="outline">
          <Link href="/dashboard/admin">Back to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
