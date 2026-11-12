// Follows: app/dashboard/admin/real-estate/titles/_components/TitleLocationDialog.tsx (the dialog that opens a unit's chain; catalogue rows 27 and 32).
// Copied locally because that Form is not exported and posts to one unit (titlePaths.unitChain); here the same fields post ONCE to
// POST /sales/buildings/:id/title-chain, which writes them to each unit's own chain (D3). CoordinateFields, coordinateError and
// typedDecimals are imported unchanged. Only the chain's own fields are sent: the owners (links) and evidence of a chain need
// the contract's body for them, which it does not name (reported as a question).
"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { CoordinateFields, coordinateError, typedDecimals, type CoordinateText } from "@/app/dashboard/admin/real-estate/titles/_components/CoordinateFields";
import { postTitleChain } from "./businesses-api";

export function TitleChainDialog({ open, onOpenChange, buildingId }: { open: boolean; onOpenChange: (v: boolean) => void; buildingId: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Unmounts on close, so each opening starts empty. */}
        <Form buildingId={buildingId} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Form({ buildingId, onClose }: { buildingId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [plotNumber, setPlotNumber] = useState("");
  const [parcelNumber, setParcelNumber] = useState("");
  const [description, setDescription] = useState("");
  const [coords, setCoords] = useState<CoordinateText>({ latitude: "", longitude: "", accuracy: "" });

  const hasLat = coords.latitude.trim() !== "";
  const hasLng = coords.longitude.trim() !== "";
  const coordInvalid =
    !!coordinateError(coords.latitude, 90, "Latitude") || !!coordinateError(coords.longitude, 180, "Longitude") || hasLat !== hasLng;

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
        // Counted from the text as typed, not from the parsed number (run decision 8).
        body.coordinateDecimals = typedDecimals(coords.latitude, coords.longitude);
        body.coordinateAccuracyM = coords.accuracy.trim() || null;
      }
      const res = await postTitleChain(buildingId, body);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: async (data) => {
      const made = data?.created.length ?? 0;
      const skipped = data?.skipped ?? [];
      adminToast({
        title: "Title chain recorded",
        description: `${made} unit${made === 1 ? "" : "s"} now ${made === 1 ? "has" : "have"} this chain.${skipped.length ? ` ${skipped.length} skipped: ${[...new Set(skipped.map((s) => s.reason))].join("; ")}` : ""}`,
      });
      await queryClient.invalidateQueries({ queryKey: ["units"] });
      onClose();
    },
    onError: (e) =>
      adminToast({ title: "Could not save", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Record the title chain for this building</DialogTitle>
        <DialogDescription>
          Entered once and written to the title chain of each unit that has none. A unit that already has a chain is left as it is.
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
