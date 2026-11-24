"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  Bell,
  Check,
  CheckCircle2,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  RotateCcw,
} from "lucide-react";
import {
  generatePdfBlobFromElement,
  InvoicePdfTemplate,
  PDF_OFFSCREEN_MOUNT_STYLE,
  PdfPreviewSurface,
  safePdfFilename,
  useCompanyPdfContext,
  type InvoicePdfData,
} from "@/components/pdf-html";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import { decodeHtmlEntities } from "@/lib/decode-html-entities";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatMoney } from "../../reports/_components/types";
import type { ReminderChannel, ReminderContext } from "./types";

type Props = {
  invoiceId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

type ChannelMeta = {
  label: string;
  shortLabel: string;
  icon: typeof Mail;
  helper: string;
  selectedBorder: string;
  selectedBg: string;
  iconColor: string;
};

const CHANNEL_META: Record<ReminderChannel, ChannelMeta> = {
  sms: {
    label: "SMS (Text Message)",
    shortLabel: "SMS",
    icon: MessageSquare,
    helper: "Sends via Hormuud SMS gateway",
    selectedBorder: "border-blue-600 ring-2 ring-blue-600/20",
    selectedBg: "bg-linear-to-br from-blue-50 to-white",
    iconColor: "text-blue-600",
  },
  whatsapp: {
    label: "WhatsApp Message",
    shortLabel: "WhatsApp",
    icon: MessageCircle,
    helper: "Sends via linked WhatsApp Web session",
    selectedBorder: "border-emerald-600 ring-2 ring-emerald-600/20",
    selectedBg: "bg-linear-to-br from-emerald-50 to-white",
    iconColor: "text-emerald-600",
  },
  email: {
    label: "Email",
    shortLabel: "Email",
    icon: Mail,
    helper: "Sends via your company Resend account",
    selectedBorder: "border-indigo-600 ring-2 ring-indigo-600/20",
    selectedBg: "bg-linear-to-br from-indigo-50 to-white",
    iconColor: "text-indigo-600",
  },
};

const MERGE_FIELDS =
  "{{tenantName}}, {{amount}}, {{totalAmount}}, {{paidAmount}}, {{remainingBalance}}, {{periodLabel}}, {{dueDate}}, {{property}}, {{unit}}, {{invoiceNumber}}, {{companyName}}, {{year}}";

function applyMerge(
  template: string,
  key: string,
  value: string,
): string {
  const dbl = new RegExp(`\\{\\{\\s*${key}\\s*\\}\\}`, "gi");
  const sgl = new RegExp(`\\{${key}\\}`, "gi");
  return template.replace(dbl, value).replace(sgl, value);
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function finishEmailMerge(html: string, notes: string): string {
  let out = html;
  if (!notes.trim()) {
    out = out
      .replace(/<div[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/div>/gi, "")
      .replace(/<p[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/p>/gi, "")
      .replace(/<tr[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/tr>/gi, "");
  }
  out = out.replace(/\{\{\s*[\w.]+\s*\}\}/g, "");
  // Drop logo <img> tags with empty src after merge.
  out = out.replace(/<img\b[^>]*\bsrc=(["'])\s*\1[^>]*>/gi, "");
  return out;
}

function renderReminderTemplate(
  template: string,
  vars: Record<string, string>,
  options?: { escapeHtmlValues?: boolean },
): string {
  const esc = options?.escapeHtmlValues !== false && /<[a-z][\s\S]*>/i.test(template);
  const v = (key: string) => {
    const raw = vars[key] ?? "";
    if (key === "companyLogo") return decodeHtmlEntities(raw);
    return esc ? escapeHtml(raw) : raw;
  };
  let out = template;
  const pairs: Array<[string, string]> = [
    ["tenantName", v("tenantName")],
    ["name", v("tenantName")],
    ["amount", v("amount")],
    ["totalAmount", v("totalAmount")],
    ["paidAmount", v("paidAmount")],
    ["remainingBalance", v("remainingBalance")],
    ["balance", v("remainingBalance")],
    ["dueDate", v("dueDate")],
    ["date", v("dueDate")],
    ["periodLabel", v("periodLabel")],
    ["period", v("periodLabel")],
    ["property", v("property")],
    ["unit", v("unit")],
    ["unitLabel", v("unit")],
    ["invoiceNumber", v("invoiceNumber")],
    ["company", v("company")],
    ["companyName", v("company")],
    ["companyLogo", v("companyLogo")],
    ["notes", v("notes")],
    ["year", v("year")],
  ];
  for (const [key, value] of pairs) {
    out = applyMerge(out, key, value);
  }
  return finishEmailMerge(out, vars.notes ?? "");
}

function isValidPhone(raw: string): boolean {
  const d = raw.trim().replace(/\D/g, "");
  return d.length >= 8;
}

function isValidEmail(raw: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}

type ChannelBadge = "ready" | "not-configured" | "missing-contact";

function getChannelBadge(
  channel: ReminderChannel,
  ctx: ReminderContext,
  phone: string,
  email: string,
): { badge: ChannelBadge; label: string } {
  const configured = ctx.channels[channel].configured;
  if (!configured) {
    return { badge: "not-configured", label: "Not configured" };
  }
  if (channel === "email") {
    const hasEmail = Boolean(email.trim() || ctx.tenant.contactEmail);
    return hasEmail
      ? { badge: "ready", label: "Ready to send" }
      : { badge: "missing-contact", label: "Missing email" };
  }
  const hasPhone = Boolean(phone.trim() || ctx.tenant.contactPhone);
  return hasPhone
    ? { badge: "ready", label: "Ready to send" }
    : { badge: "missing-contact", label: "Missing phone" };
}

function getRecipientPreview(
  channel: ReminderChannel,
  ctx: ReminderContext,
  phone: string,
  email: string,
): string {
  if (channel === "email") {
    return email.trim() || ctx.tenant.contactEmail || "No email on file";
  }
  return phone.trim() || ctx.tenant.contactPhone || "No phone on file";
}

function channelSelectable(channel: ReminderChannel, ctx: ReminderContext): boolean {
  return ctx.channels[channel].configured;
}

function channelDisabledReason(
  channel: ReminderChannel,
  ctx: ReminderContext,
): string | undefined {
  if (!ctx.channels[channel].configured) {
    if (channel === "sms") return "Hormuud SMS is not configured for your company";
    if (channel === "whatsapp") return "WhatsApp Web is not connected";
    return "Resend email is not configured for your company";
  }
  return undefined;
}

function SectionHeader({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="border-b border-slate-100 bg-linear-to-r from-slate-50 to-indigo-50/60 px-4 py-3">
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {description ? (
        <p className="mt-0.5 text-xs text-slate-500">{description}</p>
      ) : null}
    </div>
  );
}

function BadgePill({ badge, label }: { badge: ChannelBadge; label: string }) {
  const styles: Record<ChannelBadge, string> = {
    ready: "border-emerald-200 bg-emerald-50 text-emerald-700",
    "not-configured": "border-slate-200 bg-slate-100 text-slate-500",
    "missing-contact": "border-amber-200 bg-amber-50 text-amber-700",
  };
  return (
    <Badge variant="outline" className={cn("text-[10px] font-medium", styles[badge])}>
      {label}
    </Badge>
  );
}

export function ReminderDialog({ invoiceId, open, onOpenChange }: Props) {
  const { context: pdfContext } = useCompanyPdfContext();
  const pdfTemplateRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<ReminderChannel[]>([]);
  const [activeTab, setActiveTab] = useState<ReminderChannel>("sms");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [attachPdf, setAttachPdf] = useState(true);
  const [smsMessage, setSmsMessage] = useState("");
  const [whatsappMessage, setWhatsappMessage] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [sendConfirmOpen, setSendConfirmOpen] = useState(false);

  const { data: context, isLoading, error, refetch } = useQuery({
    queryKey: ["financial-invoice-reminder-context", invoiceId],
    queryFn: async () => {
      const res = await apiFetch<ReminderContext>(
        `/api/v1/admin/financial/invoices/${invoiceId}/reminder-context`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    enabled: open && !!invoiceId,
  });

  const { data: invoiceForPdf } = useQuery({
    queryKey: ["financial-invoice-pdf", invoiceId],
    queryFn: async () => {
      const res = await apiFetch<InvoicePdfData>(
        `/api/v1/admin/financial/invoices/${invoiceId}`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    enabled: open && !!invoiceId,
  });

  const needsPdfAttachment =
    attachPdf &&
    selected.some((ch) => ch === "email" || ch === "whatsapp");

  useEffect(() => {
    if (!context) return;
    setSmsMessage(context.templates.sms);
    setWhatsappMessage(context.templates.whatsapp);
    setEmailSubject(context.templates.emailSubject);
    setEmailBody(context.templates.emailBody);
    setPhone(context.tenant.contactPhone || "");
    setEmail(context.tenant.contactEmail || "");
    const defaults: ReminderChannel[] = [];
    (["sms", "whatsapp", "email"] as ReminderChannel[]).forEach((ch) => {
      if (channelSelectable(ch, context)) defaults.push(ch);
    });
    setSelected(defaults.length > 0 ? defaults : []);
    setActiveTab(defaults[0] ?? "sms");
  }, [context]);

  useEffect(() => {
    if (selected.length > 0 && !selected.includes(activeTab)) {
      setActiveTab(selected[0]);
    }
  }, [selected, activeTab]);

  const templateVars = useMemo(() => {
    if (!context) return null;
    if (context.mergeVars) {
      return { ...context.mergeVars };
    }
    const due = new Date(context.invoice.dueDate);
    const dueDate = due.toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
    const periodStart = context.invoice.periodStartDate
      ? new Date(context.invoice.periodStartDate)
      : null;
    const periodEnd = context.invoice.periodEndDate
      ? new Date(context.invoice.periodEndDate)
      : null;
    const fmt = (d: Date) =>
      d.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      });
    const remaining = formatMoney(context.invoice.balance, context.currency);
    return {
      tenantName: context.tenant.displayName,
      amount: remaining,
      totalAmount: formatMoney(
        context.invoice.totalAmount ?? context.invoice.balance,
        context.currency,
      ),
      paidAmount: formatMoney(context.invoice.paidAmount ?? 0, context.currency),
      remainingBalance: remaining,
      dueDate,
      periodLabel:
        periodStart && periodEnd
          ? `${fmt(periodStart)} – ${fmt(periodEnd)}`
          : dueDate,
      property: context.property,
      unit: context.unit,
      invoiceNumber: context.invoice.invoiceNumber,
      company: context.companyName,
      companyLogo: context.companyLogo || "",
      notes: context.invoice.notes?.trim() || "",
      year: String(due.getFullYear() || new Date().getFullYear()),
    };
  }, [context]);

  const livePreview = useMemo(() => {
    if (!templateVars || !context) return null;
    // Email body is preview-only (not edited) — prefer server-merged HTML.
    const emailBodyPreview =
      emailBody === context.templates.emailBody
        ? context.preview.emailBody
        : renderReminderTemplate(emailBody, templateVars);
    return {
      sms: renderReminderTemplate(smsMessage, templateVars),
      whatsapp: renderReminderTemplate(whatsappMessage, templateVars),
      emailSubject: renderReminderTemplate(emailSubject, templateVars),
      emailBody: emailBodyPreview,
    };
  }, [
    context,
    templateVars,
    smsMessage,
    whatsappMessage,
    emailSubject,
    emailBody,
  ]);

  const needsPhone = selected.includes("sms") || selected.includes("whatsapp");
  const needsEmail = selected.includes("email");

  const phoneValid = !needsPhone || isValidPhone(phone);
  const emailValid = !needsEmail || isValidEmail(email);

  const canSend =
    selected.length > 0 &&
    context &&
    selected.every((ch) => channelSelectable(ch, context)) &&
    phoneValid &&
    emailValid &&
    (!needsPhone || phone.trim().length > 0) &&
    (!needsEmail || email.trim().length > 0);

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!invoiceId || selected.length === 0) {
        throw new Error("Select at least one channel");
      }
      if (!phoneValid) throw new Error("Enter a valid phone number (+252…)");
      if (!emailValid) throw new Error("Enter a valid email address");

      const body: Record<string, unknown> = {
        channels: selected,
        attachPdf,
        messages: {
          sms: smsMessage,
          whatsapp: whatsappMessage,
          emailSubject,
          emailBody,
        },
      };
      if (needsPhone && phone.trim()) body.toPhone = phone.trim();
      if (needsEmail && email.trim()) body.toEmail = email.trim();

      if (needsPdfAttachment) {
        if (!pdfTemplateRef.current) {
          throw new Error("Invoice PDF is not ready — wait a moment and try again");
        }
        const { base64 } = await generatePdfBlobFromElement(
          pdfTemplateRef.current,
        );
        body.pdf = {
          base64,
          filename: safePdfFilename(
            context?.invoice.invoiceNumber ?? invoiceId,
            "Invoice",
          ),
        };
      }

      const res = await apiFetch<{
        results: Array<{ channel: ReminderChannel; success: boolean; error?: string }>;
        reminderId: string | null;
      }>(`/api/v1/admin/financial/invoices/${invoiceId}/send-reminder`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!res.success && !res.data?.results?.some((r) => r.success)) {
        throw new Error(formatApiError(res.error) || "All channels failed");
      }
      return res.data!;
    },
    onSuccess: (data) => {
      const ok = data.results.filter((r) => r.success);
      const failed = data.results.filter((r) => !r.success);
      if (ok.length > 0 && failed.length === 0) {
        adminToast({
          title: `Reminder sent via ${ok.map((r) => CHANNEL_META[r.channel].shortLabel).join(", ")}`,
        });
        onOpenChange(false);
      } else if (ok.length > 0) {
        adminToast({
          title: `Sent: ${ok.map((r) => CHANNEL_META[r.channel].shortLabel).join(", ")}. Failed: ${failed.map((r) => `${CHANNEL_META[r.channel].shortLabel}${r.error ? ` (${r.error})` : ""}`).join(", ")}`,
        });
        onOpenChange(false);
      } else {
        adminToast({
          title: "Reminder failed",
          description: failed
            .map((r) => `${CHANNEL_META[r.channel].shortLabel}: ${r.error || "failed"}`)
            .join(" · "),
          variant: "destructive",
        });
      }
    },
    onError: (e) =>
      adminToast({
        title: "Error",
        description: e instanceof Error ? e.message : "Failed to send reminder",
        variant: "destructive",
      }),
  });

  function toggleChannel(ch: ReminderChannel) {
    if (!context || !channelSelectable(ch, context)) return;
    setSelected((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch],
    );
  }

  function resetActiveMessage() {
    if (!context) return;
    if (activeTab === "sms") setSmsMessage(context.templates.sms);
    if (activeTab === "whatsapp") setWhatsappMessage(context.templates.whatsapp);
    if (activeTab === "email") {
      setEmailSubject(context.templates.emailSubject);
      setEmailBody(context.templates.emailBody);
    }
  }

  function renderChannelCard(ch: ReminderChannel) {
    if (!context) return null;
    const meta = CHANNEL_META[ch];
    const Icon = meta.icon;
    const isSelected = selected.includes(ch);
    const selectable = channelSelectable(ch, context);
    const disabledReason = channelDisabledReason(ch, context);
    const { badge, label: badgeLabel } = getChannelBadge(ch, context, phone, email);
    const recipient = getRecipientPreview(ch, context, phone, email);

    const card = (
      <button
        key={ch}
        type="button"
        disabled={!selectable}
        onClick={() => toggleChannel(ch)}
        className={cn(
          "relative rounded-xl border p-4 text-left transition-all",
          isSelected
            ? cn(meta.selectedBorder, meta.selectedBg, "shadow-sm")
            : selectable
              ? "border-slate-200 bg-white hover:border-slate-300 hover:shadow-sm"
              : "cursor-not-allowed border-slate-100 bg-slate-50 opacity-70",
        )}
      >
        <div className="flex items-start justify-between gap-2">
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
              isSelected ? "bg-white shadow-sm ring-1 ring-slate-200" : "bg-slate-100",
            )}
          >
            <Icon className={cn("h-5 w-5", meta.iconColor)} />
          </div>
          {isSelected ? (
            <div className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white">
              <Check className="h-3.5 w-3.5" />
            </div>
          ) : null}
        </div>
        <p className="mt-3 text-sm font-semibold text-slate-900">{meta.label}</p>
        <p className="mt-0.5 text-xs text-slate-500">{meta.helper}</p>
        <div className="mt-3 flex items-center gap-1.5 text-xs text-slate-600">
          {ch === "email" ? (
            <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          ) : (
            <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
          <span className={cn("truncate", recipient.includes("No ") && "text-amber-600")}>
            {recipient}
          </span>
        </div>
        <div className="mt-2">
          <BadgePill badge={badge} label={badgeLabel} />
        </div>
      </button>
    );

    if (!selectable && disabledReason) {
      return (
        <Tooltip key={ch}>
          <TooltipTrigger asChild>
            <span className="block">{card}</span>
          </TooltipTrigger>
          <TooltipContent side="top" className="max-w-xs">
            {disabledReason}
          </TooltipContent>
        </Tooltip>
      );
    }

    return card;
  }

  function renderMessageEditor() {
    if (selected.length === 0) {
      return (
        <p className="p-4 text-sm text-slate-500">
          Select at least one delivery channel to compose your message.
        </p>
      );
    }

    return (
      <div>
        {selected.length > 1 ? (
          <div className="flex gap-1 border-b border-slate-100 px-3 pt-3">
            {selected.map((ch) => {
              const meta = CHANNEL_META[ch];
              const Icon = meta.icon;
              return (
                <button
                  key={ch}
                  type="button"
                  onClick={() => setActiveTab(ch)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-t-lg px-3 py-2 text-xs font-medium transition-colors",
                    activeTab === ch
                      ? "border border-b-0 border-slate-200 bg-white text-slate-900"
                      : "text-slate-500 hover:text-slate-700",
                  )}
                >
                  <Icon className={cn("h-3.5 w-3.5", meta.iconColor)} />
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>
        ) : null}

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              Merge fields: {MERGE_FIELDS}
            </p>
            <button
              type="button"
              onClick={resetActiveMessage}
              className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              <RotateCcw className="h-3 w-3" />
              Reset to default
            </button>
          </div>

          {activeTab === "sms" && selected.includes("sms") ? (
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-600">SMS message</Label>
              <Textarea
                value={smsMessage}
                onChange={(e) => setSmsMessage(e.target.value)}
                rows={3}
                className="resize-none"
              />
              {livePreview ? (
                <div className="flex items-center justify-between text-xs">
                  <span
                    className={cn(
                      livePreview.sms.length > 160
                        ? "font-medium text-amber-600"
                        : "text-slate-500",
                    )}
                  >
                    {livePreview.sms.length} characters
                    {livePreview.sms.length > 160
                      ? " — may split into multiple SMS segments"
                      : " — single SMS segment"}
                  </span>
                  {livePreview.sms.length > 160 ? (
                    <span className="inline-flex items-center gap-1 text-amber-600">
                      <AlertCircle className="h-3 w-3" />
                      160+ chars
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {activeTab === "whatsapp" && selected.includes("whatsapp") ? (
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-600">WhatsApp message</Label>
              <Textarea
                value={whatsappMessage}
                onChange={(e) => setWhatsappMessage(e.target.value)}
                rows={5}
              />
            </div>
          ) : null}

          {activeTab === "email" && selected.includes("email") ? (
            <div className="space-y-1.5">
              <Label className="text-xs text-slate-600">Email subject</Label>
              <Input
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
              />
              <p className="text-xs text-slate-500">
                Email body uses the saved template — preview only below.
              </p>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  function renderLivePreview() {
    if (!livePreview || selected.length === 0) return null;

    return (
      <div className="space-y-3 p-4">
        {selected.includes("sms") ? (
          <div>
            <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <MessageSquare className="h-3 w-3 text-blue-500" />
              SMS preview
            </p>
            <p className="rounded-lg border border-blue-100 bg-blue-50/50 p-3 text-sm text-slate-800">
              {livePreview.sms}
            </p>
          </div>
        ) : null}
        {selected.includes("whatsapp") ? (
          <div>
            <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <MessageCircle className="h-3 w-3 text-emerald-500" />
              WhatsApp preview
            </p>
            <p className="whitespace-pre-wrap rounded-lg border border-emerald-100 bg-emerald-50/50 p-3 text-sm text-slate-800">
              {livePreview.whatsapp}
            </p>
          </div>
        ) : null}
        {selected.includes("email") ? (
          <div>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-medium text-slate-500">
              <Mail className="h-3 w-3 text-indigo-500" />
              Email preview
            </p>
            <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
              <div className="space-y-1.5 border-b border-slate-100 bg-slate-50 px-4 py-3">
                <div className="flex gap-2 text-xs text-slate-500">
                  <span className="w-14 shrink-0 font-medium">Subject</span>
                  <span className="truncate font-medium text-slate-900">
                    {livePreview.emailSubject}
                  </span>
                </div>
                {email.trim() ? (
                  <div className="flex gap-2 text-xs text-slate-500">
                    <span className="w-14 shrink-0 font-medium">To</span>
                    <span className="truncate text-slate-700">{email.trim()}</span>
                  </div>
                ) : null}
              </div>
              <iframe
                title="Email preview"
                className="h-80 w-full bg-white"
                sandbox=""
                srcDoc={livePreview.emailBody}
              />
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-4xl gap-0 overflow-hidden p-0">
        <div className="h-1 bg-linear-to-r from-slate-800 via-indigo-600 to-slate-800" />
        <DialogHeader className="space-y-1 px-6 pt-5">
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <Bell className="h-5 w-5 text-amber-500" />
            Send Payment Reminder
          </DialogTitle>
          <DialogDescription>
            Choose how to reach your tenant, review the message, and send.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[calc(92vh-10rem)] overflow-y-auto px-6 pb-2">
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
            </div>
          ) : error || !context ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {error instanceof Error ? error.message : "Failed to load reminder data"}
              <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <div className="space-y-4 py-4">
              {/* Tenant summary */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <SectionHeader title="Invoice & tenant" />
                <div className="flex flex-wrap items-start justify-between gap-4 p-4">
                  <div>
                    <p className="text-lg font-semibold text-slate-900">
                      {context.tenant.displayName}
                    </p>
                    <div className="mt-2 flex flex-wrap gap-3 text-sm text-slate-600">
                      <span className="inline-flex items-center gap-1">
                        <Phone className="h-3.5 w-3.5" />
                        {context.tenant.contactPhone || "No phone on file"}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Mail className="h-3.5 w-3.5" />
                        {context.tenant.contactEmail || "No email on file"}
                      </span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                      Outstanding
                    </p>
                    <p className="text-xl font-bold text-red-600">
                      {formatMoney(context.invoice.balance, context.currency)}
                    </p>
                    <p className="text-sm text-slate-500">
                      Due {new Date(context.invoice.dueDate).toLocaleDateString()}
                    </p>
                    <p className="text-xs text-slate-400">
                      {context.property} · {context.unit}
                    </p>
                  </div>
                </div>
              </div>

              {/* Channel picker */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <SectionHeader
                  title="Delivery channels"
                  description="Select one or more ways to notify the tenant"
                />
                <div className="grid gap-3 p-4 sm:grid-cols-3">
                  {(["sms", "whatsapp", "email"] as ReminderChannel[]).map(renderChannelCard)}
                </div>
              </div>

              {/* Recipients */}
              {(needsPhone || needsEmail) && (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <SectionHeader
                    title="Recipients"
                    description="Override the tenant contact if needed before sending"
                  />
                  <div className="space-y-3 p-4">
                    {needsPhone ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="reminder-phone" className="text-xs text-slate-600">
                          Phone number (SMS & WhatsApp)
                        </Label>
                        <Input
                          id="reminder-phone"
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+252 61xxxxxxx"
                          aria-invalid={!phoneValid}
                        />
                        <p className="text-xs text-slate-500">
                          Somalia format: +252 or 061… — pre-filled from tenant record
                        </p>
                        {!phoneValid ? (
                          <p className="text-xs text-red-600">
                            Enter a valid phone number with at least 8 digits
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                    {needsEmail ? (
                      <div className="space-y-1.5">
                        <Label htmlFor="reminder-email" className="text-xs text-slate-600">
                          Email address
                        </Label>
                        <Input
                          id="reminder-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="tenant@example.com"
                          aria-invalid={!emailValid}
                        />
                        {!emailValid ? (
                          <p className="text-xs text-red-600">Enter a valid email address</p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>
              )}

              {/* Message editor */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                <SectionHeader
                  title="Compose message"
                  description="Edit the reminder text before sending"
                />
                {renderMessageEditor()}
              </div>

              {/* Live preview */}
              {selected.length > 0 ? (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                  <SectionHeader
                    title="Live preview"
                    description="Rendered with invoice details — updates as you type"
                  />
                  {renderLivePreview()}
                </div>
              ) : null}

              {/* Invoice PDF preview */}
              {invoiceForPdf ? (
                <>
                  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
                    <SectionHeader
                      title="Invoice PDF preview"
                      description={
                        attachPdf
                          ? "This PDF will be attached for Email and WhatsApp"
                          : "Preview only — attachment is turned off"
                      }
                    />
                    <div className="p-4">
                      <PdfPreviewSurface zoom={0.42} maxHeight="360px">
                        <InvoicePdfTemplate
                          invoice={invoiceForPdf}
                          context={pdfContext}
                        />
                      </PdfPreviewSurface>
                      <p className="mt-3 flex items-start gap-2 text-xs text-slate-500">
                        <FileText className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        SMS sends text only. Email and WhatsApp include the invoice
                        PDF when attachment is enabled.
                      </p>
                    </div>
                  </div>
                  <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
                    <InvoicePdfTemplate
                      ref={pdfTemplateRef}
                      invoice={invoiceForPdf}
                      context={pdfContext}
                    />
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>

        <DialogFooter className="flex-col gap-3 border-t border-slate-100 bg-slate-50/80 px-6 py-4 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-2 sm:mr-auto">
            <Switch
              id="reminder-attach-pdf"
              checked={attachPdf}
              onCheckedChange={setAttachPdf}
            />
            <Label
              htmlFor="reminder-attach-pdf"
              className="cursor-pointer text-sm text-slate-600"
            >
              Attach invoice PDF (Email & WhatsApp)
            </Label>
          </div>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="bg-linear-to-r from-slate-800 to-slate-900 hover:from-slate-700 hover:to-slate-800"
            disabled={!canSend || sendMutation.isPending}
            onClick={() => setSendConfirmOpen(true)}
          >
            {sendMutation.isPending ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Sending…
              </>
            ) : (
              <>
                <CheckCircle2 className="mr-2 h-4 w-4" />
                Send Reminder
                {selected.length > 0 ? ` (${selected.length})` : ""}
              </>
            )}
          </Button>
        </DialogFooter>

      </DialogContent>
    </Dialog>

    <ConfirmActionDialog
      open={sendConfirmOpen}
      onOpenChange={setSendConfirmOpen}
      description={
        <>
          <p>
            Send this payment reminder via{" "}
            <span className="font-semibold text-slate-900">
              {selected.map((ch) => CHANNEL_META[ch].shortLabel).join(", ") || "selected channels"}
            </span>
            ?
          </p>
          <p className="text-xs text-slate-500">
            Messages will be delivered to the tenant immediately.
          </p>
        </>
      }
      confirmLabel="Yes, send reminder"
      tone="warning"
      loading={sendMutation.isPending}
      loadingLabel="Sending…"
      preventAutoClose
      onConfirm={() => {
        setSendConfirmOpen(false);
        sendMutation.mutate();
      }}
    />
    </>
  );
}
