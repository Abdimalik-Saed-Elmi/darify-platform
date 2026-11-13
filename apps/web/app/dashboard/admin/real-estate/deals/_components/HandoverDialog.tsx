"use client";

// Follows: app/dashboard/admin/owners/_components/BulkAssignUnitsDialog.tsx and leases/_components/SwapUnitsDialog.tsx (catalogue
// row 33): a Dialog that hands a unit's ownership to the buyer. The request is POST /units/:unitId/handover. A refusal (future
// date, buyer without an owner login, an association that needs quotas) is the API's own sentence in the standard red toast.
// Brief 16: a third choice, to "none" (the buyer becomes the owner; the API answers attached: null). Not built: a new quota schedule for a unit new to an association, and joint buyers (the API accepts both; no precedent here).
// Brief 15 B: the one exception is BUYER_HAS_NO_OWNER_LOGIN, the refusal that is the point of the screen: an inline red block
// with the API sentence and "Give the buyer an owner login" (GiveOwnerLoginDialog.tsx), which hands over again once given.

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { DateInput } from "@/components/ui/date-input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { todayLocal, dayToApiInstant } from "@/lib/local-day";
import { dealPaths } from "./deal-api";
import { dealKeys } from "./deal-types";
import { BUYER_HAS_NO_OWNER_LOGIN, GiveOwnerLoginDialog, NoOwnerLoginBlock, type NoOwnerLogin } from "./GiveOwnerLoginDialog";

/** Thrown for the refusal shown inline, so `onError` stays silent for it (CreateInvoiceForm.tsx:816-818,834). */
const SHOWN_INLINE = "shown-inline";

function HandoverBody({
  onOpenChange,
  dealId,
  unitId,
  unitText,
  buyerName,
}: {
  onOpenChange: (v: boolean) => void;
  dealId: string;
  unitId: string;
  unitText: string;
  buyerName: string;
}) {
  const queryClient = useQueryClient();
  const [to, setTo] = useState<"pm" | "assoc" | "none">("pm");
  const [associationId, setAssociationId] = useState("");
  const [transferDate, setTransferDate] = useState(todayLocal());
  const [noOwnerLogin, setNoOwnerLogin] = useState<NoOwnerLogin | null>(null);
  const [givingLoginTo, setGivingLoginTo] = useState<string | null>(null);

  const associations = useQuery({
    queryKey: ["handover-associations"],
    enabled: to === "assoc",
    queryFn: async () => {
      const res = await apiFetch<{ id: string; name: string }[]>(dealPaths.associations);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data ?? [];
    },
  });

  const handover = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(dealPaths.handover(unitId), {
        method: "POST",
        body: JSON.stringify({
          saleRef: dealId,
          to,
          associationId: to === "assoc" ? associationId : undefined,
          transferDate: dayToApiInstant(transferDate),
        }),
      });
      if (!res.success && res.code === BUYER_HAS_NO_OWNER_LOGIN) {
        const personId = (res.details as { personId?: unknown } | undefined)?.personId;
        setNoOwnerLogin({ message: formatApiError(res.error), personId: typeof personId === "string" ? personId : null });
        throw new Error(SHOWN_INLINE);
      }
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onMutate: () => setNoOwnerLogin(null),
    onSuccess: async () => {
      onOpenChange(false);
      adminToast({ title: "Unit handed over", description: `${unitText} now belongs to ${buyerName || "the buyer"}.` });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: dealKeys.list }),
        queryClient.invalidateQueries({ queryKey: ["unit"] }),
        queryClient.invalidateQueries({ queryKey: ["unit-history"] }),
        queryClient.invalidateQueries({ queryKey: ["deal-unit-owners"] }),
      ]);
    },
    onError: (e) => {
      if (e instanceof Error && e.message === SHOWN_INLINE) return;
      adminToast({ title: "Handover failed", description: e instanceof Error ? e.message : "Failed", variant: "destructive" });
    },
  });

  return (
    <>
        <DialogHeader>
          <DialogTitle>Hand over {unitText || "the unit"}</DialogTitle>
          <DialogDescription asChild>
            <div className="text-sm text-muted-foreground">
              The sale is closed. Handing over ends the seller&apos;s ownership and starts {buyerName || "the buyer"}&apos;s on the transfer date,
              ends the sales role and starts the role in the line you choose (or none), in one step. Nothing is deleted.
            </div>
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>
              Hand over into <span className="text-red-500">*</span>
            </Label>
            <Select value={to} onValueChange={(v) => setTo(v as "pm" | "assoc" | "none")}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="pm">Property Management</SelectItem>
                <SelectItem value="assoc">An owners&apos; association</SelectItem>
                <SelectItem value="none">No business yet (the buyer simply becomes the owner)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {to === "none" ? (
            <p className="text-xs text-slate-500">
              The buyer becomes the owner on the transfer date and the unit joins no business yet. A later Property Management or Association
              tick on the building takes it like any other unit.
            </p>
          ) : null}
          {to === "assoc" ? (
            <div className="space-y-1.5">
              <Label>
                Association <span className="text-red-500">*</span>
              </Label>
              <SearchableSelect
                value={associationId}
                onValueChange={setAssociationId}
                placeholder={associations.isLoading ? "Loading associations…" : "Select association"}
                searchPlaceholder="Search associations…"
                emptyText="No associations found."
                options={(associations.data ?? []).map((a) => ({ value: a.id, label: a.name }))}
              />
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label>
              Transfer date <span className="text-red-500">*</span>
            </Label>
            <DateInput value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
            <p className="text-xs text-slate-500">On or after the day the unit changes hands; not in the future.</p>
          </div>
          {noOwnerLogin ? <NoOwnerLoginBlock refusal={noOwnerLogin} onGive={() => setGivingLoginTo(noOwnerLogin.personId)} /> : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={!transferDate || (to === "assoc" && !associationId) || handover.isPending} onClick={() => handover.mutate()}>
            {handover.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Hand over unit
          </Button>
        </DialogFooter>
        <GiveOwnerLoginDialog
          personId={givingLoginTo}
          buyerName={buyerName}
          onCancel={() => setGivingLoginTo(null)}
          onGiven={() => {
            setGivingLoginTo(null);
            handover.mutate();
          }}
        />
    </>
  );
}

export function HandoverDialog({ open, onOpenChange, ...rest }: { open: boolean; onOpenChange: (v: boolean) => void; dealId: string; unitId: string; unitText: string; buyerName: string }) {
  // The body mounts when the dialog opens, so its fields start fresh each time.
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <HandoverBody onOpenChange={onOpenChange} {...rest} />
      </DialogContent>
    </Dialog>
  );
}
