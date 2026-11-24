"use client";

import { DateInput } from "@/components/ui/date-input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { isoDateOnly, defaultReportDateRange } from "./types";

export function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (next: { from: string; to: string }) => void;
}) {
  const applyPreset = (months: number) => {
    const end = new Date();
    const start = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - months, 1, 0, 0, 0, 0),
    );
    onChange({ from: isoDateOnly(start), to: isoDateOnly(end) });
  };

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-zinc-200 bg-white/90 p-4 shadow-sm sm:flex-row sm:flex-wrap sm:items-end">
      <div className="space-y-1">
        <Label htmlFor="rep-from" className="text-xs uppercase tracking-wide text-zinc-500">
          From
        </Label>
        <DateInput id="rep-from" value={from} max={to || undefined} onValueChange={(v) => onChange({ from: v, to })} className="h-10 w-44" />
      </div>
      <div className="space-y-1">
        <Label htmlFor="rep-to" className="text-xs uppercase tracking-wide text-zinc-500">
          To
        </Label>
        <DateInput id="rep-to" value={to} min={from || undefined} onValueChange={(v) => onChange({ from, to: v })} className="h-10 w-44" />
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={() => applyPreset(5)}>
          6 mo
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => applyPreset(11)}>
          12 mo
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange(defaultReportDateRange())}
        >
          Default
        </Button>
      </div>
    </div>
  );
}
