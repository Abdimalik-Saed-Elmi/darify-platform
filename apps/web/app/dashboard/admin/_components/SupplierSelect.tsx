"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ChevronsUpDown, Loader2, Plus, X } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** A business the Company buys stock or services from. */
export interface SupplierRow {
  id: string;
  name: string;
  phone?: string | null;
  notes?: string | null;
  isActive: boolean;
}

export const ACTIVE_SUPPLIERS_QUERY_KEY = ["suppliers", "active"] as const;

export function useActiveSuppliers() {
  return useQuery({
    queryKey: ACTIVE_SUPPLIERS_QUERY_KEY,
    queryFn: async () => {
      const res = await apiFetch<SupplierRow[]>("/api/v1/admin/suppliers");
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    staleTime: 60_000,
  });
}

/**
 * Pick a Supplier, or add a new one inline (prefilled with what was typed).
 * Optional: an empty value means "no Supplier". Generic — reuse it anywhere
 * something is bought (Stock In for Supplies and Shop Products, bills…).
 */
export function SupplierSelect({
  id,
  value,
  onValueChange,
  disabled,
  className,
}: {
  id?: string;
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const queryClient = useQueryClient();
  const { data: suppliers = [], isLoading } = useActiveSuppliers();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");
  const selected = suppliers.find((s) => s.id === value);

  const create = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Supplier name is required");
      const res = await apiFetch<SupplierRow>("/api/v1/admin/suppliers", {
        method: "POST",
        body: JSON.stringify({ name, phone: phone || null, notes: notes || null }),
      });
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: async (supplier) => {
      queryClient.setQueryData<SupplierRow[]>(ACTIVE_SUPPLIERS_QUERY_KEY, (old = []) =>
        [...old, supplier].sort((a, b) => a.name.localeCompare(b.name)),
      );
      await queryClient.invalidateQueries({ queryKey: ["suppliers"] });
      onValueChange(supplier.id);
      setAdding(false);
      adminToast({ title: "Supplier added", description: supplier.name });
    },
    onError: (e: Error) =>
      adminToast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  const startAdding = () => {
    setName(search.trim());
    setPhone("");
    setNotes("");
    setOpen(false);
    setAdding(true);
  };

  return (
    <>
      <div className="flex gap-2">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              id={id}
              type="button"
              variant="outline"
              role="combobox"
              aria-expanded={open}
              disabled={disabled}
              className={cn(
                "h-10 min-w-0 flex-1 justify-between px-3 font-normal text-slate-900 hover:bg-white",
                !selected && "text-slate-400",
                className,
              )}
            >
              <span className="truncate">
                {selected ? selected.name : isLoading ? "Loading Suppliers…" : "No Supplier"}
              </span>
              <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
            </Button>
          </PopoverTrigger>
          <PopoverContent
            className="w-(--radix-popover-trigger-width) border-slate-200 bg-white p-0 text-slate-900 shadow-md"
            align="start"
          >
            <Command>
              <CommandInput
                placeholder="Search Suppliers…"
                value={search}
                onValueChange={setSearch}
              />
              <CommandList>
                <CommandEmpty>No Supplier found.</CommandEmpty>
                <CommandGroup>
                  {suppliers.map((s) => (
                    <CommandItem
                      key={s.id}
                      value={`${s.name} ${s.phone ?? ""} ${s.id}`}
                      onSelect={() => {
                        onValueChange(s.id);
                        setOpen(false);
                      }}
                    >
                      <Check
                        className={cn(
                          "mr-2 h-4 w-4 shrink-0",
                          value === s.id ? "opacity-100" : "opacity-0",
                        )}
                      />
                      <span className="truncate">{s.name}</span>
                      {s.phone ? (
                        <span className="ml-auto pl-2 text-xs text-slate-400">{s.phone}</span>
                      ) : null}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
              <div className="border-t border-slate-100 p-1">
                <button
                  type="button"
                  onClick={startAdding}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-sm font-medium text-teal-700 hover:bg-teal-50"
                >
                  <Plus className="h-4 w-4" />
                  {search.trim() ? `Add "${search.trim()}" as a new Supplier` : "Add new Supplier"}
                </button>
              </div>
            </Command>
          </PopoverContent>
        </Popover>
        {value ? (
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-10 w-10 shrink-0"
            aria-label="Clear Supplier"
            disabled={disabled}
            onClick={() => onValueChange("")}
          >
            <X className="h-4 w-4" />
          </Button>
        ) : null}
      </div>

      <Dialog open={adding} onOpenChange={(o) => !create.isPending && setAdding(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>New Supplier</DialogTitle>
            <DialogDescription>
              A business you buy stock or services from. You can pick it again next time.
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              e.stopPropagation();
              create.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="supplier-name" required>
                Name
              </Label>
              <Input
                id="supplier-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={120}
                autoFocus
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="supplier-phone">Phone (optional)</Label>
              <Input
                id="supplier-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                inputMode="tel"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="supplier-notes">Notes (optional)</Label>
              <Textarea
                id="supplier-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="resize-none"
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAdding(false)}
                disabled={create.isPending}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={create.isPending || !name.trim()}>
                {create.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Add Supplier
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
