import { Info } from "lucide-react";

/** Where a Utility Charge lands — shown on the list and the readings sheet. */
export function PlacementHelp() {
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs text-slate-600">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <p>
        Each charge is invoiced immediately — on the month&apos;s invoice if nothing has
        been paid on it yet, otherwise on its own utility invoice. Zero usage records the
        reading without billing.
      </p>
    </div>
  );
}
