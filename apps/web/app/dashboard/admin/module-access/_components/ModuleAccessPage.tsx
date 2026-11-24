"use client";

// Follows: app/dashboard/admin/users/_components/UserFormPage.tsx (page shell) and UserForm.tsx:298 (the "Assigned buildings"
// Checkbox block, state and toggle handler at :41-43,111-119), here over modules and users (catalogue row 37).
import { useEffect, useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import {
  MODULE_ACCESS_KEY, MODULE_ACCESS_PATH, useModuleAccess,
  type AccessModule, type ModuleKey,
} from "./module-access-api";

const cell = (userId: string, capability: ModuleKey) => `${userId}:${capability}`;

// Two states (the owner, PLATFORM.md section 4): on, or not part of the plan. The middle note -
// "read only for your company" - went with the state it described.
const USE_NOTE: Record<AccessModule["currentUse"]["use"], string | null> = {
  full: null,
  none: "Not part of your company's plan. Contact Sukaan to add it.",
};

export function ModuleAccessPage() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useModuleAccess();
  const [granted, setGranted] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!data) return;
    const next: Record<string, boolean> = {};
    for (const u of data.users) {
      for (const m of data.modules) next[cell(u.id, m.capability)] = u.access[m.capability]?.granted ?? false;
    }
    setGranted(next);
  }, [data]);

  /*
   * A GRANT SAYS WHY (the owner, PLATFORM.md section 4): "a switch that turns off a third of
   * someone's product and records 'no reason' is not an audit." The API now refuses a grant or a
   * revoke without a reason, and one save can change several boxes, so the reason is asked once and
   * covers every change in that save - which is also how a person thinks about it: they are doing
   * one thing ("Faysal took over the Association books"), not five.
   */
  const [reasonOpen, setReasonOpen] = useState(false);
  const [reason, setReason] = useState("");

  const toggle = (userId: string, capability: ModuleKey, checked: boolean) =>
    setGranted((prev) => ({ ...prev, [cell(userId, capability)]: checked }));

  // Only the boxes the administrator changed are sent.
  const changes = useMemo(() => {
    if (!data) return [];
    return data.users.flatMap((u) =>
      data.modules.flatMap((m) => {
        const now = !!granted[cell(u.id, m.capability)];
        return now === (u.access[m.capability]?.granted ?? false) ? [] : [{ userId: u.id, capability: m.capability, granted: now }];
      }),
    );
  }, [data, granted]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      // Revokes go first so a refused grant never leaves a person with more access than before.
      for (const c of [...changes].sort((a, b) => Number(a.granted) - Number(b.granted))) {
        const res = await apiFetch(`${MODULE_ACCESS_PATH}/users/${c.userId}/${c.capability}`, {
          method: "PUT",
          body: JSON.stringify({ granted: c.granted, reason: reason.trim() }),
        });
        if (!res.success) throw new Error(formatApiError(res.error));
      }
    },
    onSuccess: () => {
      setReasonOpen(false);
      setReason("");
      adminToast({ title: "Module access updated" });
      void queryClient.invalidateQueries({ queryKey: MODULE_ACCESS_KEY });
    },
    onError: (e: Error) => {
      adminToast({ title: "Could not update module access", description: e.message, variant: "destructive" });
      void queryClient.invalidateQueries({ queryKey: MODULE_ACCESS_KEY });
    },
  });

  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-3xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="-ml-2 gap-2 text-slate-600">
          <Link href="/dashboard/admin/users">
            <ChevronLeft className="h-4 w-4" />
            Back to users
          </Link>
        </Button>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <div className="h-1.5 bg-linear-to-r from-slate-800 via-slate-600 to-slate-800" />
          <div className="border-b border-slate-100 px-6 py-6 md:px-10">
            <h1 className="text-xl font-bold tracking-tight text-slate-900 md:text-2xl">Module access</h1>
            <p className="mt-1 text-sm text-slate-500">Choose which of your staff may enter each module.</p>
          </div>
          <div className="px-6 py-8 md:px-10">
            {isLoading && <p className="text-sm text-slate-500">Loading…</p>}
            {error && <p className="text-sm text-red-600">{error.message}</p>}
            {data && (
              <form
                className="space-y-8"
                onSubmit={(e) => {
                  e.preventDefault();
                  setReasonOpen(true);
                }}
              >
                {data.modules.map((m) => (
                  <div key={m.capability} className="space-y-2">
                    <Label className="flex items-center gap-2">
                      <KeyRound className="h-4 w-4 text-slate-500" />
                      {m.name}
                    </Label>
                    {USE_NOTE[m.currentUse.use] && (
                      <p className="text-xs text-amber-700">{USE_NOTE[m.currentUse.use]}</p>
                    )}
                    <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50/80 p-3">
                      {!data.users.length ? (
                        <p className="text-xs text-amber-700">No staff logins yet.</p>
                      ) : (
                        data.users.map((u) => (
                          <label
                            key={u.id}
                            className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-white"
                          >
                            <Checkbox
                              checked={!!granted[cell(u.id, m.capability)]}
                              onCheckedChange={(c) => toggle(u.id, m.capability, Boolean(c))}
                            />
                            <span>{u.name}</span>
                            <span className="text-xs text-slate-500">
                              {u.email} · {u.role === "ADMIN" ? "Admin" : "Manager"}
                            </span>
                          </label>
                        ))
                      )}
                    </div>
                  </div>
                ))}

                <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-2 sm:flex-row sm:justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    className="border-slate-200"
                    onClick={() => setGranted(Object.fromEntries(data.users.flatMap((u) => data.modules.map((m) => [cell(u.id, m.capability), u.access[m.capability]?.granted ?? false]))))}
                    disabled={saveMutation.isPending || changes.length === 0}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    className="bg-slate-900 hover:bg-slate-800"
                    disabled={saveMutation.isPending || changes.length === 0}
                  >
                    {saveMutation.isPending ? "Saving…" : "Save changes"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </div>
      </div>

      <ConfirmActionDialog
        open={reasonOpen}
        onOpenChange={(open) => {
          setReasonOpen(open);
          if (!open) setReason("");
        }}
        title="Why is this changing?"
        description={
          <>
            <p>
              {changes.length === 1
                ? "One person's access to a module is changing."
                : `${changes.length} changes to people's module access.`}{" "}
              The reason is kept with the change, so anyone reading the audit later can see why.
            </p>
            <div className="space-y-1.5">
              <Label htmlFor="grant-reason" className="text-sm font-medium text-slate-700">
                Reason <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="grant-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Took over the Association books"
                rows={2}
                disabled={saveMutation.isPending}
              />
            </div>
          </>
        }
        confirmLabel="Save changes"
        confirmDisabled={!reason.trim()}
        loading={saveMutation.isPending}
        loadingLabel="Saving…"
        preventAutoClose
        onConfirm={() => saveMutation.mutate()}
      />
    </main>
  );
}
