"use client";

import { useEffect, useMemo, useRef, useState, type Ref } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  Check,
  FileText,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  RotateCcw,
  Send,
} from "lucide-react";
import {
  generateMultiPagePdfBlobFromElement,
  OwnerInvoicePdfTemplate,
  OwnerReceiptPdfTemplate,
  PDF_OFFSCREEN_MOUNT_STYLE,
  PdfPreviewSurface,
  safePdfFilename,
  useCompanyPdfContext,
} from "@/components/pdf-html";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import { adminToast } from "@/lib/admin-toast";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  OWNER_INVOICE_API,
  type OwnerInvoiceDetail,
  type OwnerInvoicePayment,
  type OwnerMessageContext,
} from "@/lib/owner-invoices";

type Channel = "sms" | "whatsapp" | "email";
const CHANNELS: Channel[] = ["whatsapp", "sms", "email"];

const CHANNEL_META: Record<
  Channel,
  { label: string; short: string; icon: typeof Mail; helper: string; selected: string; iconColor: string }
> = {
  whatsapp: {
    label: "WhatsApp",
    short: "WhatsApp",
    icon: MessageCircle,
    helper: "Linked WhatsApp Web session, PDF attached",
    selected: "border-emerald-600 ring-2 ring-emerald-600/20 bg-emerald-50/60",
    iconColor: "text-emerald-600",
  },
  sms: {
    label: "SMS",
    short: "SMS",
    icon: MessageSquare,
    helper: "Text only via the SMS gateway",
    selected: "border-blue-600 ring-2 ring-blue-600/20 bg-blue-50/60",
    iconColor: "text-blue-600",
  },
  email: {
    label: "Email",
    short: "Email",
    icon: Mail,
    helper: "Company Resend account, PDF attached",
    selected: "border-indigo-600 ring-2 ring-indigo-600/20 bg-indigo-50/60",
    iconColor: "text-indigo-600",
  },
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Client-side merge mirroring the server's renderEmailTemplate ({key} and {{key}}). */
function renderTemplate(template: string, vars: Record<string, string>): string {
  const esc = /<[a-z][\s\S]*>/i.test(template);
  return template.replace(/\{\{\s*(\w+)\s*\}\}|\{(\w+)\}/g, (match, a, b) => {
    const key = (a ?? b) as string;
    if (!(key in vars)) return match;
    return esc ? escapeHtml(vars[key]) : vars[key];
  });
}

const isValidPhone = (raw: string) => raw.trim().replace(/\D/g, "").length >= 8;
const isValidEmail = (raw: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw.trim());

function disabledReason(ch: Channel, ctx: OwnerMessageContext): string | null {
  if (!ctx.channels[ch].configured) {
    if (ch === "sms") return "SMS is not configured";
    if (ch === "whatsapp") return "WhatsApp is not connected";
    return "Email is not configured";
  }
  return null;
}

type Props = {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  kind: "invoice" | "receipt";
  invoice?: OwnerInvoiceDetail;
  payment?: OwnerInvoicePayment;
  onSent?: () => void;
};

/**
 * Send an Owner Invoice or an Owner Invoice Payment Receipt to the Owner by
 * WhatsApp / SMS / email, with the PDF built here and attached.
 */
export function OwnerSendDialog({ open, onOpenChange, kind, invoice, payment, onSent }: Props) {
  const id = kind === "invoice" ? invoice?.id : payment?.id;
  const { context: pdfContext } = useCompanyPdfContext();
  const pdfRef = useRef<HTMLDivElement>(null);

  const [selected, setSelected] = useState<Channel[]>([]);
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [attachPdf, setAttachPdf] = useState(true);
  const [sms, setSms] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [emailSubject, setEmailSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");

  const { data: ctx, isLoading, error, refetch } = useQuery({
    queryKey: ["owner-invoices", "message-context", kind, id],
    queryFn: async () => {
      const res = await apiFetch<OwnerMessageContext>(
        kind === "invoice"
          ? OWNER_INVOICE_API.messageContext(id!)
          : OWNER_INVOICE_API.receiptContext(id!),
      );
      if (!res.success || !res.data) throw new Error(formatApiError(res.error));
      return res.data;
    },
    enabled: open && !!id,
  });

  useEffect(() => {
    if (!ctx) return;
    setSms(ctx.templates.sms);
    setWhatsapp(ctx.templates.whatsapp);
    setEmailSubject(ctx.templates.emailSubject);
    setEmailBody(ctx.templates.emailBody);
    setPhone(ctx.owner.phone ?? "");
    setEmail(ctx.owner.email ?? "");
    setSelected(
      CHANNELS.filter(
        (ch) =>
          ctx.channels[ch].configured &&
          (ch === "email" ? Boolean(ctx.owner.email) : Boolean(ctx.owner.phone)),
      ),
    );
  }, [ctx]);

  const preview = useMemo(() => {
    if (!ctx) return null;
    const v = ctx.mergeVars;
    return {
      sms: renderTemplate(sms, v),
      whatsapp: renderTemplate(whatsapp, v),
      emailSubject: renderTemplate(emailSubject, v),
      emailBody: renderTemplate(emailBody, v),
    };
  }, [ctx, sms, whatsapp, emailSubject, emailBody]);

  const needsPhone = selected.includes("sms") || selected.includes("whatsapp");
  const needsEmail = selected.includes("email");
  const phoneOk = !needsPhone || isValidPhone(phone);
  const emailOk = !needsEmail || isValidEmail(email);
  const needsPdf = attachPdf && (selected.includes("email") || selected.includes("whatsapp"));
  const canSend = Boolean(ctx) && selected.length > 0 && phoneOk && emailOk;
  const docLabel = kind === "invoice" ? "owner invoice" : "receipt";

  const send = useMutation({
    mutationFn: async () => {
      if (!id || !ctx) throw new Error("Nothing to send");
      const body: Record<string, unknown> = {
        channels: selected,
        attachPdf,
        messages: { sms, whatsapp, emailSubject, emailBody },
      };
      if (needsPhone) body.toPhone = phone.trim();
      if (needsEmail) body.toEmail = email.trim();
      if (needsPdf) {
        if (!pdfRef.current) throw new Error("The PDF is not ready yet — try again");
        const { base64 } = await generateMultiPagePdfBlobFromElement(pdfRef.current);
        body.pdf = {
          base64,
          filename: safePdfFilename(
            ctx.documentNumber,
            kind === "invoice" ? "Owner-Invoice" : "Owner-Receipt",
          ),
        };
      }
      const res = await apiFetch<{
        results: Array<{ channel: Channel; success: boolean; error?: string }>;
      }>(kind === "invoice" ? OWNER_INVOICE_API.send(id) : OWNER_INVOICE_API.sendReceipt(id), {
        method: "POST",
        body: JSON.stringify(body),
      });
      // 422 = every channel failed; results still describe why.
      if (!res.data?.results) throw new Error(formatApiError(res.error) || "Failed to send");
      return res.data.results;
    },
    onSuccess: (results) => {
      const ok = results.filter((r) => r.success);
      const failed = results.filter((r) => !r.success);
      const names = (rs: typeof results) => rs.map((r) => CHANNEL_META[r.channel].short).join(", ");
      if (ok.length === 0) {
        adminToast({
          title: `Could not send the ${docLabel}`,
          description: failed.map((r) => `${CHANNEL_META[r.channel].short}: ${r.error || "failed"}`).join(" · "),
          variant: "destructive",
        });
        return;
      }
      adminToast({
        title: `Sent via ${names(ok)}`,
        description: failed.length
          ? `Failed: ${failed.map((r) => `${CHANNEL_META[r.channel].short}${r.error ? ` (${r.error})` : ""}`).join(", ")}`
          : undefined,
      });
      onSent?.();
      onOpenChange(false);
    },
    onError: (e: Error) =>
      adminToast({ title: "Send failed", description: e.message, variant: "destructive" }),
  });

  const toggle = (ch: Channel) => {
    if (!ctx || disabledReason(ch, ctx)) return;
    setSelected((prev) => (prev.includes(ch) ? prev.filter((c) => c !== ch) : [...prev, ch]));
  };

  const resetMessages = () => {
    if (!ctx) return;
    setSms(ctx.templates.sms);
    setWhatsapp(ctx.templates.whatsapp);
    setEmailSubject(ctx.templates.emailSubject);
    setEmailBody(ctx.templates.emailBody);
  };

  const pdfTemplate = (ref?: Ref<HTMLDivElement>) =>
    kind === "invoice" && invoice ? (
      <OwnerInvoicePdfTemplate ref={ref} invoice={invoice} context={pdfContext} />
    ) : kind === "receipt" && payment ? (
      <OwnerReceiptPdfTemplate ref={ref} payment={payment} context={pdfContext} />
    ) : null;

  const amountLine =
    kind === "invoice" && invoice
      ? { label: "Balance due", value: formatMoney(invoice.balance), sub: invoice.invoiceNumber }
      : payment
        ? { label: "Amount paid", value: formatMoney(payment.amount), sub: payment.receiptNumber }
        : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] max-w-3xl gap-0 overflow-hidden p-0">
        <DialogHeader className="space-y-1 border-b border-slate-100 px-6 pb-4 pt-5">
          <DialogTitle className="flex items-center gap-2 text-slate-900">
            <Send className="h-5 w-5 text-slate-700" />
            {kind === "invoice" ? "Send owner invoice" : "Send payment receipt"}
          </DialogTitle>
          <DialogDescription>
            {kind === "invoice"
              ? "Send the owner invoice to the owner with the PDF attached."
              : "Confirm the payment to the owner, showing what is still outstanding."}
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[calc(92vh-10rem)] space-y-4 overflow-y-auto px-6 py-4">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="h-7 w-7 animate-spin text-slate-400" />
            </div>
          ) : error || !ctx ? (
            <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
              {(error as Error)?.message || "Failed to load"}
              <Button variant="outline" size="sm" className="ml-3" onClick={() => refetch()}>
                Retry
              </Button>
            </div>
          ) : (
            <>
              {/* Owner */}
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-slate-200 bg-white p-4">
                <div>
                  <p className="text-base font-semibold text-slate-900">{ctx.owner.name}</p>
                  <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Phone className="h-3.5 w-3.5" />
                      {ctx.owner.phone || "No phone on file"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Mail className="h-3.5 w-3.5" />
                      {ctx.owner.email || "No email on file"}
                    </span>
                  </div>
                </div>
                {amountLine && (
                  <div className="text-right">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                      {amountLine.label}
                    </p>
                    <p className="text-lg font-bold tabular-nums text-slate-900">{amountLine.value}</p>
                    <p className="text-xs text-slate-400">{amountLine.sub}</p>
                  </div>
                )}
              </div>

              {/* Channels */}
              <div className="grid gap-2 sm:grid-cols-3">
                {CHANNELS.map((ch) => {
                  const meta = CHANNEL_META[ch];
                  const Icon = meta.icon;
                  const reason = disabledReason(ch, ctx);
                  const on = selected.includes(ch);
                  const missing =
                    !reason && (ch === "email" ? !ctx.owner.email : !ctx.owner.phone);
                  return (
                    <button
                      key={ch}
                      type="button"
                      disabled={Boolean(reason)}
                      onClick={() => toggle(ch)}
                      title={reason ?? undefined}
                      className={cn(
                        "relative rounded-md border p-3 text-left transition-all",
                        on
                          ? meta.selected
                          : reason
                            ? "cursor-not-allowed border-slate-100 bg-slate-50 opacity-70"
                            : "border-slate-200 bg-white hover:border-slate-300",
                      )}
                    >
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-2 text-sm font-semibold text-slate-900">
                          <Icon className={cn("h-4 w-4", meta.iconColor)} />
                          {meta.label}
                        </span>
                        {on && (
                          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-slate-900 text-white">
                            <Check className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">{meta.helper}</p>
                      <Badge
                        variant="outline"
                        className={cn(
                          "mt-2 text-[10px] font-medium",
                          reason
                            ? "border-slate-200 bg-slate-100 text-slate-500"
                            : missing
                              ? "border-amber-200 bg-amber-50 text-amber-700"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700",
                        )}
                      >
                        {reason ?? (missing ? (ch === "email" ? "Missing email" : "Missing phone") : "Ready")}
                      </Badge>
                    </button>
                  );
                })}
              </div>

              {/* Recipients */}
              {(needsPhone || needsEmail) && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {needsPhone && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-600">Phone (SMS & WhatsApp)</Label>
                      <Input
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+252 61xxxxxxx"
                        aria-invalid={!phoneOk}
                      />
                      {!phoneOk && <p className="text-xs text-red-600">Enter a valid phone number</p>}
                    </div>
                  )}
                  {needsEmail && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-600">Email</Label>
                      <Input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="owner@example.com"
                        aria-invalid={!emailOk}
                      />
                      {!emailOk && <p className="text-xs text-red-600">Enter a valid email address</p>}
                    </div>
                  )}
                </div>
              )}

              {/* Messages */}
              {selected.length > 0 && (
                <div className="space-y-3 rounded-md border border-slate-200 bg-white p-4">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-800">Message</p>
                    <button
                      type="button"
                      onClick={resetMessages}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    Merge fields: {Object.keys(ctx.mergeVars).map((k) => `{${k}}`).join(", ")}
                  </p>
                  {selected.includes("whatsapp") && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-600">WhatsApp</Label>
                      <Textarea value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} rows={5} />
                      <p className="whitespace-pre-wrap rounded-md border border-emerald-100 bg-emerald-50/50 p-3 text-xs text-slate-700">
                        {preview?.whatsapp}
                      </p>
                    </div>
                  )}
                  {selected.includes("sms") && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-600">SMS</Label>
                      <Textarea value={sms} onChange={(e) => setSms(e.target.value)} rows={3} className="resize-none" />
                      <p className="rounded-md border border-blue-100 bg-blue-50/50 p-3 text-xs text-slate-700">
                        {preview?.sms}
                      </p>
                    </div>
                  )}
                  {selected.includes("email") && (
                    <div className="space-y-1.5">
                      <Label className="text-xs text-slate-600">Email subject</Label>
                      <Input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)} />
                      <div className="overflow-hidden rounded-md border border-slate-200">
                        <div className="border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                          <span className="font-medium text-slate-900">{preview?.emailSubject}</span>
                        </div>
                        <iframe
                          title="Email preview"
                          className="h-64 w-full bg-white"
                          sandbox=""
                          srcDoc={preview?.emailBody}
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* PDF preview */}
              <div className="rounded-md border border-slate-200 bg-white p-4">
                <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-slate-800">
                  <FileText className="h-4 w-4 text-slate-500" />
                  PDF preview
                </p>
                <PdfPreviewSurface zoom={0.4} maxHeight="340px">
                  {pdfTemplate()}
                </PdfPreviewSurface>
                <p className="mt-2 text-xs text-slate-500">
                  {attachPdf
                    ? "Attached to WhatsApp and email. SMS carries the text only."
                    : "Preview only — attachment is turned off."}
                </p>
              </div>
              <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
                {pdfTemplate(pdfRef)}
              </div>
            </>
          )}
        </div>

        <DialogFooter className="flex-col gap-3 border-t border-slate-100 bg-slate-50/80 px-6 py-4 sm:flex-row sm:items-center">
          <div className="flex flex-1 items-center gap-2 sm:mr-auto">
            <Switch id="owner-send-attach" checked={attachPdf} onCheckedChange={setAttachPdf} />
            <Label htmlFor="owner-send-attach" className="cursor-pointer text-sm text-slate-600">
              Attach PDF
            </Label>
          </div>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            className="bg-slate-900 text-white hover:bg-slate-800"
            disabled={!canSend || send.isPending}
            onClick={() => send.mutate()}
          >
            {send.isPending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Send className="mr-2 h-4 w-4" />
            )}
            Send{selected.length > 0 ? ` (${selected.length})` : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
