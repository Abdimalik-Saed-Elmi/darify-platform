// Follows: app/dashboard/admin/financial/expense-categories/_components/List.tsx (catalogue row 22, shape 3: the small "add" Dialog,
// lines 188-237: Name field, right-aligned Cancel (outline) and Save (bg-slate-900), error as a destructive toast). The phone is the
// shared CountryPhoneField. It calls POST /admin/persons and nothing else: it records a PERSON ONLY (owner ruling). No owner, tenant,
// user or login is created here, and there is no role choice, no password and no "also make an owner". The API records the person
// and then answers with possible duplicates (the same phone or ID number) as a warning; the person is already saved, so the warning
// is shown in the dialog before the person is used.
"use client";

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CountryPhoneField } from "@/components/ui/country-phone-field";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { DEFAULT_COUNTRY_NAME } from "@/lib/countries";
import { businessKeys, type PersonOption } from "./businesses-api";

type Duplicate = { id: string; name: string; phone?: string | null; nationalId?: string | null; passportNumber?: string | null };
type Recorded = { person: PersonOption; duplicates: Duplicate[] };

export function NewPersonDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (person: PersonOption) => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [country, setCountry] = useState(DEFAULT_COUNTRY_NAME);
  const [phone, setPhone] = useState("");
  const [nationalId, setNationalId] = useState("");
  const [recorded, setRecorded] = useState<Recorded | null>(null);

  const reset = () => {
    setName("");
    setCountry(DEFAULT_COUNTRY_NAME);
    setPhone("");
    setNationalId("");
    setRecorded(null);
  };
  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) reset();
  };
  const finish = (person: PersonOption) => {
    onCreated(person);
    close(false);
  };

  // A phone that is only the dial code the field filled in is not a number.
  const phoneGiven = phone.replace(/\D/g, "").length >= 6;

  const save = useMutation({
    mutationFn: async (): Promise<Recorded> => {
      if (!name.trim()) throw new Error("Name is required");
      if (!phoneGiven) throw new Error("A phone number is required");
      const res = await apiFetch<PersonOption>("/api/v1/admin/persons", {
        method: "POST",
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          ...(nationalId.trim() ? { nationalId: nationalId.trim() } : {}),
        }),
      });
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      const warnings = (res as { warnings?: { possibleDuplicates?: Duplicate[] } }).warnings;
      return { person: res.data, duplicates: warnings?.possibleDuplicates ?? [] };
    },
    onSuccess: async (out) => {
      await queryClient.invalidateQueries({ queryKey: businessKeys.persons });
      adminToast({ title: "Person recorded" });
      if (out.duplicates.length === 0) finish(out.person);
      else setRecorded(out);
    },
    onError: (e) => adminToast({ title: "Error", description: e instanceof Error ? e.message : "Failed", variant: "destructive" }),
  });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New person</DialogTitle>
        </DialogHeader>
        {recorded ? (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
              <div className="flex items-center gap-2 font-medium">
                <AlertTriangle className="h-4 w-4" />
                This may be someone already on record
              </div>
              <p className="mt-1">
                {recorded.person.name} is saved. The same phone number or ID number is already held by:
              </p>
              <ul className="mt-2 space-y-1">
                {recorded.duplicates.map((d) => (
                  <li key={d.id}>
                    <span className="font-medium">{d.name}</span>
                    <span className="text-amber-800">
                      {[d.phone, d.nationalId, d.passportNumber].filter(Boolean).map((v) => ` · ${v}`)}
                    </span>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-amber-800">To use one of them instead, close this and search for them in the list.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => close(false)}>
                Close
              </Button>
              <Button className="bg-slate-900 hover:bg-slate-800" onClick={() => finish(recorded.person)}>
                Use {recorded.person.name}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="new-person-name" className="text-sm font-medium text-slate-700">
                Name <span className="text-red-500">*</span>
              </Label>
              <Input id="new-person-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-person-phone" className="text-sm font-medium text-slate-700">
                Phone <span className="text-red-500">*</span>
              </Label>
              <CountryPhoneField
                country={country}
                phone={phone}
                countryId="new-person-country"
                phoneId="new-person-phone"
                onChange={(next) => {
                  setCountry(next.country);
                  setPhone(next.phone);
                }}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-person-national-id" className="text-sm font-medium text-slate-700">
                National ID
              </Label>
              <Input id="new-person-national-id" value={nationalId} onChange={(e) => setNationalId(e.target.value)} />
              <p className="text-xs text-slate-500">This records a person only. It does not make them an owner, a tenant or a user.</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => close(false)}>
                Cancel
              </Button>
              <Button
                className="bg-slate-900 hover:bg-slate-800"
                disabled={!name.trim() || !phoneGiven || save.isPending}
                onClick={() => save.mutate()}
              >
                {save.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
