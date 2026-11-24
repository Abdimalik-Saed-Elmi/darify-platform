// Follows: app/dashboard/admin/financial/expense-categories/_components/List.tsx:188-234 (dialog form on a register, pattern 3 shape 3;
// catalogue row 27). Adds the next owner to the chain (POST links). The owner is a new Person given by identity, or, Brief 16, ticked "The company itself" (the tick row of buildings/_components/BusinessesStep.tsx:493)
// and sent as owner: { companySelf: true } with no name or ID.
"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { DateInput } from "@/components/ui/date-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { titlePaths } from "./title-api";
import { ACQUIRED_BY, titleKeys } from "./title-types";

export function AddOwnerDialog({
  open,
  onOpenChange,
  unitId,
  chainId,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  unitId: string;
  chainId: string;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <Form unitId={unitId} chainId={chainId} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Form({ unitId, chainId, onClose }: { unitId: string; chainId: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [company, setCompany] = useState(false);
  const [name, setName] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [acquiredOn, setAcquiredOn] = useState("");
  const [relinquishedOn, setRelinquishedOn] = useState("");
  const [acquiredBy, setAcquiredBy] = useState("PURCHASE");
  const [note, setNote] = useState("");

  const save = useMutation({
    mutationFn: async () => {
      const res = await apiFetch(titlePaths.links(chainId), {
        method: "POST",
        body: JSON.stringify({
          owner: company ? { companySelf: true } : { identity: { name: name.trim(), nationalId: nationalId.trim() || null } },
          acquiredOn: acquiredOn || null,
          relinquishedOn: relinquishedOn || null,
          acquiredBy,
          note: note.trim() || null,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res;
    },
    onSuccess: async () => {
      adminToast({ title: "Owner added to the chain" });
      await queryClient.invalidateQueries({ queryKey: titleKeys.chain(unitId) });
      onClose();
    },
    onError: (e) =>
      adminToast({ title: "Could not add owner", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Add an owner to the chain</DialogTitle>
        <DialogDescription>Owners are kept in sequence, oldest first. The new owner follows the last one on the chain.</DialogDescription>
      </DialogHeader>
      <div className="space-y-3">
        <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2.5">
        <Checkbox checked={company} onCheckedChange={(v) => setCompany(!!v)} />
        <span className="text-sm text-slate-700">The company itself</span>
        </label>
        {!company && (
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>National ID</Label>
              <Input value={nationalId} onChange={(e) => setNationalId(e.target.value)} />
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Acquired on</Label>
            <DateInput value={acquiredOn} onChange={(e) => setAcquiredOn(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Relinquished on</Label>
            <DateInput value={relinquishedOn} onChange={(e) => setRelinquishedOn(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1.5">
          <Label>Acquired by</Label>
          <Select value={acquiredBy} onValueChange={setAcquiredBy}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ACQUIRED_BY.map((a) => (
                <SelectItem key={a.value} value={a.value}>
                  {a.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label>Note</Label>
          <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} className="border-slate-200" />
        </div>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Cancel
        </Button>
        <Button type="button" className="bg-slate-900" disabled={(!company && !name.trim()) || save.isPending} onClick={() => save.mutate()}>
          {save.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Add owner
        </Button>
      </DialogFooter>
    </>
  );
}
