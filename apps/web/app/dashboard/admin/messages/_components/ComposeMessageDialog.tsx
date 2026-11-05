"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Mail, MessageSquare, Phone, Send } from "lucide-react";

import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Textarea } from "@/components/ui/textarea";
import { adminToast } from "@/lib/admin-toast";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import {
  tenantDisplayEmail,
  tenantDisplayName,
  tenantDisplayPhone,
} from "@/lib/tenant-display";
import { cn } from "@/lib/utils";
import type { OutboundChannel, TenantOption } from "./types";

const CHANNELS: {
  id: OutboundChannel;
  label: string;
  hint: string;
  icon: typeof Mail;
}[] = [
  {
    id: "EMAIL",
    label: "Email",
    hint: "Send via company Resend",
    icon: Mail,
  },
  {
    id: "WHATSAPP",
    label: "WhatsApp",
    hint: "Linked WhatsApp Web session",
    icon: MessageSquare,
  },
  {
    id: "SMS",
    label: "SMS",
    hint: "Hormuud SMS gateway",
    icon: Phone,
  },
];

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ComposeMessageDialog({ open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [channel, setChannel] = useState<OutboundChannel>("EMAIL");
  const [tenantId, setTenantId] = useState("");
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);

  const { data: tenants = [] } = useQuery({
    queryKey: ["admin-tenants-for-messages"],
    queryFn: async () => {
      const res = await apiFetch<TenantOption[]>(
        "/api/v1/admin/tenants?limit=200&isActive=true",
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data || [];
    },
    enabled: open,
    staleTime: 60_000,
  });

  const tenantOptions = useMemo(
    () =>
      tenants.map((t) => ({
        value: t.id,
        label: tenantDisplayName(t),
        keywords: [tenantDisplayEmail(t), tenantDisplayPhone(t) || ""]
          .filter(Boolean)
          .join(" "),
      })),
    [tenants],
  );

  useEffect(() => {
    if (!tenantId) return;
    const t = tenants.find((x) => x.id === tenantId);
    if (!t) return;
    if (channel === "EMAIL") {
      const email = t.contactEmail?.trim() || t.user?.email?.trim() || "";
      if (email) setTo(email);
    } else {
      const phone = t.contactPhone?.trim() || t.user?.phone?.trim() || "";
      if (phone) setTo(phone);
    }
  }, [tenantId, channel, tenants]);

  const reset = () => {
    setChannel("EMAIL");
    setTenantId("");
    setTo("");
    setSubject("");
    setBody("");
    setConfirmOpen(false);
  };

  const sendMutation = useMutation({
    mutationFn: async () => {
      const res = await apiFetch("/api/v1/admin/messages", {
        method: "POST",
        body: JSON.stringify({
          channel,
          to: to.trim(),
          subject: channel === "EMAIL" ? subject.trim() : undefined,
          body: body.trim(),
          tenantId: tenantId || undefined,
        }),
      });
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data;
    },
    onSuccess: () => {
      adminToast({ title: "Message sent" });
      queryClient.invalidateQueries({ queryKey: ["admin-outbound-messages"] });
      reset();
      onOpenChange(false);
    },
    onError: (e) => {
      setConfirmOpen(false);
      adminToast({
        title: "Send failed",
        description: e instanceof Error ? e.message : "Failed to send",
        variant: "destructive",
      });
    },
  });

  const canSubmit =
    to.trim().length > 0 &&
    body.trim().length > 0 &&
    (channel !== "EMAIL" || subject.trim().length > 0);

  const channelMeta = CHANNELS.find((c) => c.id === channel)!;

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) reset();
          onOpenChange(next);
        }}
      >
        <DialogContent className="max-h-[92vh] overflow-y-auto border-slate-200 sm:max-w-xl">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="text-xl font-semibold tracking-tight text-slate-900">
              Compose message
            </DialogTitle>
            <DialogDescription className="text-slate-500">
              Choose a channel, pick a tenant or enter a recipient, then send.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 pt-2">
            <div
              className="grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-1.5"
              role="tablist"
              aria-label="Message channel"
            >
              {CHANNELS.map((c) => {
                const active = channel === c.id;
                const Icon = c.icon;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setChannel(c.id)}
                    className={cn(
                      "flex flex-col items-center gap-1 rounded-xl px-2 py-3 text-center transition",
                      active
                        ? "bg-white text-slate-900 shadow-sm ring-1 ring-slate-200"
                        : "text-slate-500 hover:text-slate-800",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span className="text-xs font-semibold">{c.label}</span>
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-slate-500">{channelMeta.hint}</p>

            <div className="space-y-2">
              <Label className="text-xs text-slate-500">Tenant (optional)</Label>
              <SearchableSelect
                id="compose-tenant"
                value={tenantId || "__none__"}
                onValueChange={(v) => setTenantId(v === "__none__" ? "" : v)}
                options={[
                  { value: "__none__", label: "No tenant — enter manually" },
                  ...tenantOptions,
                ]}
                placeholder="Search tenants…"
                searchPlaceholder="Name, email, or phone…"
                emptyText="No tenants found."
                className="border-slate-200 bg-white"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-xs text-slate-500">
                {channel === "EMAIL" ? "Email address" : "Phone number"}
              </Label>
              <Input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder={
                  channel === "EMAIL" ? "tenant@example.com" : "+252…"
                }
                className="border-slate-200"
              />
            </div>

            {channel === "EMAIL" ? (
              <div className="space-y-2">
                <Label className="text-xs text-slate-500">Subject</Label>
                <Input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Subject line"
                  className="border-slate-200"
                />
              </div>
            ) : null}

            <div className="space-y-2">
              <Label className="text-xs text-slate-500">Message</Label>
              <Textarea
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write your message…"
                rows={6}
                className="resize-none border-slate-200"
              />
              <p className="text-right text-[11px] text-slate-400">
                {body.length.toLocaleString()} / 10,000
              </p>
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="border-slate-200"
              >
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!canSubmit || sendMutation.isPending}
                onClick={() => setConfirmOpen(true)}
                className="gap-2 bg-slate-900 text-white hover:bg-slate-800"
              >
                {sendMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Send {channelMeta.label}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <ConfirmActionDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Send this message?"
        description={
          <>
            <p>
              Send via <strong>{channelMeta.label}</strong> to{" "}
              <strong>{to.trim()}</strong>
              {channel === "EMAIL" && subject.trim()
                ? ` — “${subject.trim()}”`
                : ""}
              .
            </p>
            <p className="text-slate-500">This cannot be undone.</p>
          </>
        }
        confirmLabel="Yes, send"
        tone="default"
        loading={sendMutation.isPending}
        preventAutoClose
        onConfirm={() => sendMutation.mutate()}
      />
    </>
  );
}
