"use client";

import { useMemo, useState } from "react";
import Link from "@/lib/portal-link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Send } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { invalidateSmsCaches } from "@/lib/admin-query-invalidation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
type RecipientOption = {
  id: string;
  name: string;
  email: string;
  role: string;
};

type RecipientScope =
  | "ALL_TENANTS"
  | "BUILDING_TENANTS"
  | "OWNERS"
  | "STAFF"
  | "MANUAL"
  | "SELECTED_USERS";

type BuildingLite = { id: string; name: string };

const SCOPE_LABELS: Record<RecipientScope, string> = {
  ALL_TENANTS: "All tenants",
  BUILDING_TENANTS: "Tenants in a building",
  OWNERS: "Property owners",
  STAFF: "Staff (assignments + admins)",
  MANUAL: "Manual phone numbers",
  SELECTED_USERS: "Selected users (with phone on profile)",
};

export default function AdminSendSmsPage() {
  const queryClient = useQueryClient();
  const [message, setMessage] = useState("");
  const [scope, setScope] = useState<RecipientScope>("ALL_TENANTS");
  const [buildingId, setBuildingId] = useState("");
  const [manualRaw, setManualRaw] = useState("");
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(
    () => new Set(),
  );

  const { data: buildings } = useQuery({
    queryKey: ["buildings", "sms-send"],
    queryFn: async () => {
      const res = await apiFetch<BuildingLite[]>("/api/v1/admin/buildings");
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to load buildings");
      }
      return res.data ?? [];
    },
  });

  const { data: recipients } = useQuery({
    queryKey: ["sms-recipients"],
    queryFn: async () => {
      const res = await apiFetch<RecipientOption[]>(
        "/api/v1/admin/sms/recipients?limit=200",
      );
      if (!res.success) {
        throw new Error(
          formatApiError(res.error) || "Failed to load recipients",
        );
      }
      return res.data ?? [];
    },
  });

  const manualNumbers = useMemo(() => {
    return manualRaw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }, [manualRaw]);

  const bulkMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        message: message.trim(),
        recipientScope: scope,
      };
      if (scope === "BUILDING_TENANTS") body.buildingId = buildingId;
      if (scope === "MANUAL") body.manualNumbers = manualNumbers;
      if (scope === "SELECTED_USERS") body.userIds = [...selectedUserIds];

      const res = await apiFetch<{
        batchId: string;
        recipientCount: number;
        succeeded: number;
        failed: number;
      }>("/api/v1/admin/sms/bulk", {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Bulk send failed");
      }
      return res.data;
    },
    onSuccess: async (data) => {
      adminToast({
        title: "Bulk SMS queued",
        description: `${data.succeeded} sent, ${data.failed} failed (${data.recipientCount} recipients).`,
      });
      await invalidateSmsCaches(queryClient);
      setMessage("");
      setManualRaw("");
      setSelectedUserIds(new Set());
    },
    onError: (e: Error) => {
      adminToast({
        title: "Error",
        description: e.message,
        variant: "destructive",
      });
    },
  });

  const canSubmit =
    message.trim().length > 0 &&
    !(scope === "BUILDING_TENANTS" && !buildingId) &&
    !(scope === "MANUAL" && manualNumbers.length === 0) &&
    !(scope === "SELECTED_USERS" && selectedUserIds.size === 0);

  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          "radial-gradient(circle at 15% 10%, #e0e7ff 0%, #f8fafc 28%, #faf5ff 100%)",
      }}
    >
      <div className="mx-auto max-w-3xl space-y-6">
        <Button variant="ghost" size="sm" asChild className="gap-2">
          <Link href="/dashboard/admin/notifications">
            <ArrowLeft className="h-4 w-4" />
            Back to SMS
          </Link>
        </Button>

        <Card className="border-slate-200 shadow-lg">
          <CardHeader>
            <CardTitle className="text-2xl">Send SMS</CardTitle>
            <CardDescription>
              Bulk-send via Hormuud. Recipients are resolved from live tenant,
              lease, and user records.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="space-y-2">
              <Label>Message</Label>
              <Textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="min-h-[120px] rounded-xl"
                placeholder="Short operational message…"
                maxLength={2000}
              />
              <p className="text-xs text-slate-500">
                {message.trim().length}/2000 characters
              </p>
            </div>

            <div className="space-y-2">
              <Label>Audience</Label>
              <Select
                value={scope}
                onValueChange={(v) => setScope(v as RecipientScope)}
              >
                <SelectTrigger className="rounded-xl">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(SCOPE_LABELS) as RecipientScope[]).map((k) => (
                    <SelectItem key={k} value={k}>
                      {SCOPE_LABELS[k]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {scope === "BUILDING_TENANTS" ? (
              <div className="space-y-2">
                <Label>Building</Label>
                <SearchableSelect
                  value={buildingId}
                  onValueChange={setBuildingId}
                  placeholder="Select building"
                  searchPlaceholder="Search buildings…"
                  emptyText="No buildings found."
                  className="rounded-xl"
                  options={(buildings ?? []).map((b) => ({
                    value: b.id,
                    label: b.name,
                  }))}
                />
              </div>
            ) : null}

            {scope === "MANUAL" ? (
              <div className="space-y-2">
                <Label>Phone numbers</Label>
                <Textarea
                  value={manualRaw}
                  onChange={(e) => setManualRaw(e.target.value)}
                  className="min-h-[100px] rounded-xl font-mono text-sm"
                  placeholder={"One per line, or comma-separated\n25261XXXXXXX"}
                />
              </div>
            ) : null}

            {scope === "SELECTED_USERS" ? (
              <div className="space-y-2">
                <Label>Select users</Label>
                <ScrollArea className="h-[220px] rounded-xl border border-slate-200 bg-white p-3">
                  <div className="space-y-2 pr-3">
                    {(recipients ?? []).map((u) => (
                      <label
                        key={u.id}
                        className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-slate-50"
                      >
                        <Checkbox
                          checked={selectedUserIds.has(u.id)}
                          onCheckedChange={(c) => {
                            setSelectedUserIds((prev) => {
                              const next = new Set(prev);
                              if (c === true) next.add(u.id);
                              else next.delete(u.id);
                              return next;
                            });
                          }}
                        />
                        <span className="text-sm">
                          {u.name}{" "}
                          <span className="text-slate-500">({u.email})</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </ScrollArea>
              </div>
            ) : null}

            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                className="rounded-full px-8"
                disabled={!canSubmit || bulkMutation.isPending}
                onClick={() => bulkMutation.mutate()}
              >
                {bulkMutation.isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Sending…
                  </>
                ) : (
                  <>
                    <Send className="mr-2 h-4 w-4" />
                    Send SMS
                  </>
                )}
              </Button>
              <Button variant="outline" asChild>
                <Link href="/dashboard/admin/notifications/sms-logs">
                  View SMS logs
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
