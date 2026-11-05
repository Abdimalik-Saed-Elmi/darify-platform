"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle,
  Bell,
  Check,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  RotateCcw,
  Send,
} from "lucide-react";
import { ConfirmActionDialog } from "@/components/confirm-action-dialog";
import { BillPdfTemplate } from "@/components/pdf-html/BillPdfTemplate";
import {
  generatePdfBlobFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "@/components/pdf-html/generatePdf";
import { useUtilityPdfContext } from "@/components/pdf-html/useUtilityPdfContext";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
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
import { formatMoney, type UtilityBill } from "../types";

type ReminderChannel = "sms" | "whatsapp" | "email";

type UtilityReminderContext = {
  bill: {
    id: string;
    billNumber: string;
    totalAmount: number;
    dueDate: string;
    status: string;
  };
  tenant: {
    id: string;
    displayName: string;
    contactPhone: string | null;
    contactEmail: string | null;
  };
  property: string;
  unit: string;
  companyName: string;
  currency: string;
  channels: {
    sms: { configured: boolean; hasPhone: boolean };
    whatsapp: { configured: boolean; hasPhone: boolean };
    email: { configured: boolean; hasEmail: boolean };
  };
  templates: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
  preview: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
};

type Props = {
  billId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** send = draft bill delivery with PDF; reminder = unpaid sent bill nudge */
  mode?: "send" | "reminder";
};

const CHANNEL_META = {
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
} as const;

const MERGE_FIELDS =
  "{tenantName}, {amount}, {dueDate}, {property}, {unit}, {invoiceNumber}, {company}";

function renderTemplate(template: string, vars: Record<string, string>) {
  return template
    .replace(/\{tenantName\}/g, vars.tenantName)
    .replace(/\{amount\}/g, vars.amount)
    .replace(/\{dueDate\}/g, vars.dueDate)
    .replace(/\{property\}/g, vars.property)
    .replace(/\{unit\}/g, vars.unit)
    .replace(/\{invoiceNumber\}/g, vars.invoiceNumber)
    .replace(/\{company\}/g, vars.company);
}

function isValidPhone(raw: string) {
  return raw.trim().replace(/\D/g, "").length >= 8;
}

function isValidEmail(raw: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());
}

function channelSelectable(ch: ReminderChannel, ctx: UtilityReminderContext) {
  return ctx.channels[ch].configured;
}

function channelDisabledReason(ch: ReminderChannel, ctx: UtilityReminderContext) {
  if (!ctx.channels[ch].configured) {
    if (ch === "sms") return "Configure SMS in Settings → Integrations";
    if (ch === "whatsapp") return "Connect WhatsApp in Settings → Integrations";
    return "Configure Resend email in Settings → Integrations";
  }
  return undefined;
}

export function UtilityBillReminderDialog({
  billId,
  open,
  onOpenChange,
  mode = "reminder",
}: Props) {
  const queryClient = useQueryClient();
  const { context: pdfContext } = useUtilityPdfContext();
  const pdfTemplateRef = useRef<HTMLDivElement>(null);
  const isSendMode = mode === "send";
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

  const contextEndpoint = isSendMode
    ? `/api/v1/utility/bills/${billId}/send-context`
    : `/api/v1/utility/bills/${billId}/reminder-context`;

  const { data: context, isLoading, error, refetch } = useQuery({
    queryKey: [isSendMode ? "utility-bill-send-context" : "utility-bill-reminder-context", billId],
    queryFn: async () => {
      const res = await apiFetch<UtilityReminderContext>(contextEndpoint);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    enabled: open && !!billId,
  });

  const isResend = isSendMode && context?.bill.status === "SENT";

  const { data: billForPdf } = useQuery({
    queryKey: ["utility-bill-pdf", billId],
    queryFn: async () => {
      const res = await apiFetch<UtilityBill>(`/api/v1/utility/bills/${billId}`);
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    enabled: open && !!billId,
  });

  const needsPdfAttachment =
    attachPdf && selected.some((ch) => ch === "email" || ch === "whatsapp");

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
    setSelected(defaults);
    setActiveTab(defaults[0] ?? "sms");
  }, [context]);

  const templateVars = useMemo(() => {
    if (!context) return null;
    return {
      tenantName: context.tenant.displayName,
      amount: formatMoney(context.bill.totalAmount),
      dueDate: new Date(context.bill.dueDate).toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      }),
      property: context.property,
      unit: context.unit,
      invoiceNumber: context.bill.billNumber,
      company: context.companyName,
    };
  }, [context]);

  const livePreview = useMemo(() => {
    if (!templateVars) return null;
    return {
      sms: renderTemplate(smsMessage, templateVars),
      whatsapp: renderTemplate(whatsappMessage, templateVars),
      emailSubject: renderTemplate(emailSubject, templateVars),
      emailBody: renderTemplate(emailBody, templateVars),
    };
  }, [templateVars, smsMessage, whatsappMessage, emailSubject, emailBody]);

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
    (!needsPhone || phone.trim()) &&
    (!needsEmail || email.trim());

  const sendMutation = useMutation({
    mutationFn: async () => {
      if (!billId || selected.length === 0) throw new Error("Select a channel");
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
          throw new Error("Bill PDF is not ready — wait a moment and try again");
        }
        const { base64 } = await generatePdfBlobFromElement(pdfTemplateRef.current);
        body.pdf = {
          base64,
          filename: safePdfFilename(
            context?.bill.billNumber ?? billId,
            "Bill",
          ),
        };
      }

      const endpoint = isSendMode
        ? `/api/v1/utility/bills/${billId}/send`
        : `/api/v1/utility/bills/${billId}/send-reminder`;

      const res = await apiFetch<{
        results: Array<{ channel: ReminderChannel; success: boolean; error?: string }>;
      }>(endpoint, {
        method: "POST",
        body: JSON.stringify(body),
      });
      if (!res.success && !res.data?.results?.some((r) => r.success)) {
        throw new Error(formatApiError(res.error) || "All channels failed");
      }
      return res.data!;
    },
    onSuccess: async (data) => {
      const ok = data.results.filter((r) => r.success);
      const failed = data.results.filter((r) => !r.success);
      if (ok.length > 0) {
        if (isSendMode && billId) {
          await queryClient.invalidateQueries({ queryKey: ["utility-bill", billId] });
          await queryClient.invalidateQueries({ queryKey: ["utility-bills"] });
          await queryClient.invalidateQueries({ queryKey: ["utility-dashboard"] });
        }
        adminToast({
          title: isSendMode
            ? isResend
              ? `Bill resent via ${ok.map((r) => CHANNEL_META[r.channel].shortLabel).join(", ")}`
              : `Bill sent via ${ok.map((r) => CHANNEL_META[r.channel].shortLabel).join(", ")}`
            : `Reminder sent via ${ok.map((r) => CHANNEL_META[r.channel].shortLabel).join(", ")}`,
          description:
            failed.length > 0
              ? failed.map((r) => `${CHANNEL_META[r.channel].shortLabel}: ${r.error}`).join(" · ")
              : undefined,
        });
        onOpenChange(false);
      } else {
        adminToast({
          title: isSendMode ? "Send failed" : "Reminder failed",
          description: failed.map((r) => r.error).join(" · "),
          variant: "destructive",
        });
      }
    },
    onError: (e: Error) =>
      adminToast({ title: "Error", description: e.message, variant: "destructive" }),
  });

  function toggleChannel(ch: ReminderChannel) {
    if (!context || !channelSelectable(ch, context)) return;
    setSelected((prev) =>
      prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch],
    );
  }

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-4xl gap-0 overflow-hidden p-0">
        <div
          className={cn(
            "h-1",
            isSendMode
              ? "bg-linear-to-r from-slate-800 via-emerald-500 to-slate-800"
              : "bg-linear-to-r from-slate-800 via-amber-500 to-slate-800",
          )}
        />
        <DialogHeader className="space-y-1 px-6 pt-5">
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            {isSendMode ? (
              <Send className="h-5 w-5 text-emerald-500" />
            ) : (
              <Bell className="h-5 w-5 text-amber-500" />
            )}
            {isSendMode
              ? isResend
                ? "Resend bill to tenant"
                : "Send bill to tenant"
              : "Send bill payment reminder"}
          </DialogTitle>
          <DialogDescription>
            {isSendMode
              ? isResend
                ? "Resend the bill PDF via SMS, WhatsApp, or email."
                : "Deliver the bill PDF via SMS, WhatsApp, or email."
              : "Reach your tenant via SMS, WhatsApp, or email — configure channels in"}{" "}
            {!isSendMode && (
              <Link href="/dashboard/utility/settings/integrations" className="text-indigo-600 underline">
                Settings → Integrations
              </Link>
            )}
            {!isSendMode && "."}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[calc(92vh-10rem)] overflow-y-auto px-6 pb-2">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-8 w-8 animate-spin text-slate-400" />
            </div>
          ) : error || !context ? (
            <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {(error as Error)?.message ?? "Failed to load"}
              <Button variant="outline" size="sm" className="mt-3" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <div className="space-y-4 py-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                <p className="text-lg font-semibold text-slate-900">
                  {context.tenant.displayName}
                </p>
                <div className="mt-2 flex flex-wrap gap-3 text-sm text-slate-600">
                  <span className="inline-flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5" />
                    {context.tenant.contactPhone || "No phone"}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Mail className="h-3.5 w-3.5" />
                    {context.tenant.contactEmail || "No email"}
                  </span>
                </div>
                <div className="mt-4 flex justify-between border-t border-slate-100 pt-4">
                  <div>
                    <p className="text-xs uppercase text-slate-500">Bill</p>
                    <p className="font-semibold">#{context.bill.billNumber}</p>
                    <p className="text-xs text-slate-500">
                      {context.property} · {context.unit}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xl font-bold text-red-600">
                      {formatMoney(context.bill.totalAmount)}
                    </p>
                    <p className="text-xs text-slate-500">
                      Due {new Date(context.bill.dueDate).toLocaleDateString()}
                    </p>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
                <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                  <p className="text-sm font-semibold text-slate-800">Delivery channels</p>
                </div>
                <div className="grid gap-3 p-4 sm:grid-cols-3">
                  {(["sms", "whatsapp", "email"] as ReminderChannel[]).map((ch) => {
                    const meta = CHANNEL_META[ch];
                    const Icon = meta.icon;
                    const isSelected = selected.includes(ch);
                    const selectable = channelSelectable(ch, context);
                    const reason = channelDisabledReason(ch, context);
                    const card = (
                      <button
                        key={ch}
                        type="button"
                        disabled={!selectable}
                        onClick={() => toggleChannel(ch)}
                        className={cn(
                          "relative rounded-xl border p-4 text-left transition-all",
                          isSelected
                            ? cn(meta.selectedBorder, meta.selectedBg)
                            : selectable
                              ? "border-slate-200 hover:border-slate-300"
                              : "cursor-not-allowed opacity-60",
                        )}
                      >
                        {isSelected && (
                          <div className="absolute right-3 top-3 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-white">
                            <Check className="h-3.5 w-3.5" />
                          </div>
                        )}
                        <Icon className={cn("h-5 w-5", meta.iconColor)} />
                        <p className="mt-2 text-sm font-semibold">{meta.label}</p>
                        <p className="text-xs text-slate-500">{meta.helper}</p>
                      </button>
                    );
                    if (!selectable && reason) {
                      return (
                        <Tooltip key={ch}>
                          <TooltipTrigger asChild>
                            <span className="block">{card}</span>
                          </TooltipTrigger>
                          <TooltipContent>{reason}</TooltipContent>
                        </Tooltip>
                      );
                    }
                    return card;
                  })}
                </div>
              </div>

              {(needsPhone || needsEmail) && (
                <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
                  <p className="text-sm font-semibold text-slate-800">Recipients</p>
                  {needsPhone && (
                    <div>
                      <Label className="text-xs">Phone (SMS & WhatsApp)</Label>
                      <Input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                  )}
                  {needsEmail && (
                    <div>
                      <Label className="text-xs">Email</Label>
                      <Input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1"
                      />
                    </div>
                  )}
                </div>
              )}

              {selected.length > 0 && (
                <div className="rounded-xl border border-slate-200 bg-white shadow-sm">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
                    <p className="text-sm font-semibold">Message</p>
                    <button
                      type="button"
                      onClick={() => {
                        if (!context) return;
                        if (activeTab === "sms") setSmsMessage(context.templates.sms);
                        if (activeTab === "whatsapp")
                          setWhatsappMessage(context.templates.whatsapp);
                        if (activeTab === "email") {
                          setEmailSubject(context.templates.emailSubject);
                          setEmailBody(context.templates.emailBody);
                        }
                      }}
                      className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1"
                    >
                      <RotateCcw className="h-3 w-3" /> Reset
                    </button>
                  </div>
                  <p className="px-4 pt-3 text-xs text-slate-500">Fields: {MERGE_FIELDS}</p>
                  <div className="space-y-3 p-4">
                    {selected.includes("sms") && (
                      <Textarea
                        value={smsMessage}
                        onChange={(e) => setSmsMessage(e.target.value)}
                        rows={3}
                      />
                    )}
                    {selected.includes("whatsapp") && (
                      <Textarea
                        value={whatsappMessage}
                        onChange={(e) => setWhatsappMessage(e.target.value)}
                        rows={4}
                      />
                    )}
                    {selected.includes("email") && (
                      <div className="space-y-1.5">
                        <Label className="text-xs text-slate-600">Email subject</Label>
                        <Input
                          value={emailSubject}
                          onChange={(e) => setEmailSubject(e.target.value)}
                          placeholder="Subject"
                        />
                        <p className="text-xs text-slate-500">
                          Email body uses the saved template — preview only below.
                        </p>
                      </div>
                    )}
                  </div>
                  {livePreview && (
                    <div className="border-t border-slate-100 p-4 space-y-3 text-sm">
                      {selected.includes("sms") && (
                        <p className="rounded-lg bg-blue-50 p-2">{livePreview.sms}</p>
                      )}
                      {selected.includes("whatsapp") && (
                        <p className="whitespace-pre-wrap rounded-lg bg-emerald-50 p-2">
                          {livePreview.whatsapp}
                        </p>
                      )}
                      {selected.includes("email") && (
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
                            </div>
                            <iframe
                              title="Email preview"
                              className="h-80 w-full bg-white"
                              sandbox=""
                              srcDoc={livePreview.emailBody}
                            />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {selected.some((ch) => ch === "email" || ch === "whatsapp") && (
          <div className="flex items-center gap-2 border-t border-slate-100 px-6 py-3">
            <Checkbox
              id="attach-bill-pdf"
              checked={attachPdf}
              onCheckedChange={(v) => setAttachPdf(v === true)}
            />
            <Label htmlFor="attach-bill-pdf" className="text-sm font-normal text-slate-700">
              Attach bill PDF to email and WhatsApp
            </Label>
          </div>
        )}

        <DialogFooter className="border-t border-slate-100 px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className={isSendMode ? "bg-emerald-600 hover:bg-emerald-700" : "bg-amber-600 hover:bg-amber-700"}
            disabled={!canSend || sendMutation.isPending}
            onClick={() => setSendConfirmOpen(true)}
          >
            {sendMutation.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : isSendMode ? (
              <Send className="mr-2 h-4 w-4" />
            ) : (
              <Bell className="mr-2 h-4 w-4" />
            )}
            {isSendMode ? (isResend ? "Resend bill" : "Send bill") : "Send reminder"}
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
            {isSendMode
              ? isResend
                ? "Resend this bill via"
                : "Send this bill via"
              : "Send this bill reminder via"}{" "}
            <span className="font-semibold text-slate-900">
              {selected.map((ch) => CHANNEL_META[ch].shortLabel).join(", ") || "selected channels"}
            </span>
            ?
          </p>
          <p className="text-xs text-slate-500">
            {isSendMode
              ? isResend
                ? "Messages will be delivered immediately."
                : "The bill will be marked as sent and messages delivered immediately."
              : "Messages will be delivered immediately."}
          </p>
        </>
      }
      confirmLabel={
        isSendMode ? (isResend ? "Yes, resend bill" : "Yes, send bill") : "Yes, send reminder"
      }
      tone={isSendMode ? "default" : "warning"}
      loading={sendMutation.isPending}
      loadingLabel="Sending…"
      preventAutoClose
      onConfirm={() => {
        setSendConfirmOpen(false);
        sendMutation.mutate();
      }}
    />
    {billForPdf && (
      <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
        <BillPdfTemplate ref={pdfTemplateRef} bill={billForPdf} context={pdfContext} />
      </div>
    )}
    </>
  );
}
