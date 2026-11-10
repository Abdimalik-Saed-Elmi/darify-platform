// Follows: app/dashboard/admin/financial/expense-categories/_components/List.tsx:188-234 (dialog form on a register, pattern 3 shape 3;
// catalogue rows 27 and 32). Creates the unit's chain (POST) or edits its location (PATCH). Sends coordinateDecimals counted
// from the raw text as typed (run decision 8).
"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { CoordinateFields, coordinateError, typedDecimals, type CoordinateText } from "./CoordinateFields";
import { titlePaths } from "./title-api";
import { titleKeys, type TitleChainView } from "./title-types";

export function TitleLocationDialog({
  open,
  onOpenChange,
  unitId,
  chain,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  unitId: string;
  /** Present: edit (PATCH). Absent: open the chain (POST). */
  chain: TitleChainView | null;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Unmounts on close, so each opening starts from the saved values. */}
        <Form unitId={unitId} chain={chain} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Form({ unitId, chain, onClose }: { unitId: string; chain: TitleChainView | null; onClose: () => void }) {
  const queryClient = useQueryClient();
  const c = chain?.chain;
  const [plotNumber, setPlotNumber] = useState(c?.plotNumber ?? "");
  const [parcelNumber, setParcelNumber] = useState(c?.parcelNumber ?? "");
  const [description, setDescription] = useState(c?.plotDescription ?? "");
  const [coords, setCoords] = useState<CoordinateText>({
    // Shown to the precision recorded at entry, so an edit that leaves the reading alone does not re-count it shorter.
    latitude: c?.latitude != null ? (c.coordinateDecimals != null ? c.latitude.toFixed(c.coordinateDecimals) : String(c.latitude)) : "",
    longitude: c?.longitude != null ? (c.coordinateDecimals != null ? c.longitude.toFixed(c.coordinateDecimals) : String(c.longitude)) : "",
    accuracy: c?.coordinateAccuracyM != null ? String(c.coordinateAccuracyM) : "",
  });

  const hasLat = coords.latitude.trim() !== "";
  const hasLng = coords.longitude.trim() !== "";
  const coordInvalid =
    !!coordinateError(coords.latitude, 90, "Latitude") ||
    !!coordinateError(coords.longitude, 180, "Longitude") ||
    hasLat !== hasLng;

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        plotNumber: plotNumber.trim() || null,
        parcelNumber: parcelNumber.trim() || null,
        plotDescription: description.trim() || null,
      };
      if (hasLat && hasLng) {
        body.latitude = coords.latitude.trim();
        body.longitude = coords.longitude.trim();
        // Counted from the text as typed, not from the parsed number.
        body.coordinateDecimals = typedDecimals(coords.latitude, coords.longitude);
        body.coordinateAccuracyM = coords.accuracy.trim() || null;
      }
      const res = await apiFetch(chain ? titlePaths.chain(chain.chain.id) : titlePaths.unitChain(unitId), {
        method: chain ? "PATCH" : "POST",
        body: JSON.stringify(body),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: chain ? "Location updated" : "Title chain opened" });
      await queryClient.invalidateQueries({ queryKey: titleKeys.chain(unitId) });
      onClose();
    },
    onError: (e) =>
      adminToast({ title: "Could not save", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{chain ? "Edit plot and location" : "Open the title chain"}</DialogTitle>
        <DialogDescription>
          The plot identity and the surveyed reading. A reading typed to four decimal places or more counts as location evidence when sales are compared.
        </DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Plot number</Label>
            <Input value={plotNumber} onChange={(e) => setPlotNumber(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Parcel number</Label>
            <Input value={parcelNumber} onChange={(e) => setParcelNumber(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Description</Label>
          <Textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="border-slate-200" />
        </div>
        <CoordinateFields value={coords} onChange={setCoords} disabled={save.isPending} />
        {hasLat !== hasLng && <p className="text-xs text-red-600">Give both latitude and longitude, or neither.</p>}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" className="bg-slate-900" disabled={coordInvalid || save.isPending} onClick={() => save.mutate()}>
          {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
