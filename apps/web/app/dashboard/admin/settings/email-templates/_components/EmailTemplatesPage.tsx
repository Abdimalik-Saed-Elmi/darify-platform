"use client";

import { useEffect, useMemo, useRef, useState, type ElementType } from "react";
import Link from "next/link";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowLeft,
  CheckCircle2,
  Code2,
  Eye,
  FileText,
  Loader2,
  Mail,
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Info,
  Trash2,
} from "lucide-react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import {
  ConfirmActionDialog,
  useConfirmDialog,
} from "@/components/confirm-action-dialog";
import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import { apiFetch } from "@/lib/api-client";
import { adminToast } from "@/lib/admin-toast";
import { formatApiError } from "@/lib/format-api-error";
import { cn } from "@/lib/utils";
import { decodeHtmlEntities, safeImageSrc } from "@/lib/decode-html-entities";
import { formatMoney } from "@/lib/money";

type EmailTemplateType = "INVOICE" | "RECEIPT" | "OTHER";

type EmailTemplate = {
  id: string;
  companyId: string;
  name: string;
  type: EmailTemplateType;
  subject: string;
  htmlBody: string;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

type ListResponse = {
  templates: EmailTemplate[];
  placeholders: string[];
};

type EditorState = {
  id: string | null;
  name: string;
  type: EmailTemplateType;
  subject: string;
  htmlBody: string;
  isDefault: boolean;
  isActive: boolean;
};

const QUERY_KEY = ["admin", "email-templates"] as const;
const NEW_TEMPLATE_VALUE = "__new__";

const TYPE_META: Record<
  EmailTemplateType,
  {
    label: string;
    description: string;
    sendLabel: string;
    icon: ElementType;
  }
> = {
  INVOICE: {
    label: "Invoice",
    description: "Rent reminders & overdue notices",
    sendLabel: "invoice reminders",
    icon: FileText,
  },
  RECEIPT: {
    label: "Receipt",
    description: "Payment confirmations",
    sendLabel: "payment receipts",
    icon: Receipt,
  },
  OTHER: {
    label: "Other",
    description: "General tenant notices",
    sendLabel: "general emails",
    icon: Mail,
  },
};

const EMPTY_EDITOR = (type: EmailTemplateType): EditorState => ({
  id: null,
  name: "",
  type,
  subject: "",
  htmlBody: `<!DOCTYPE html>
<html>
<body style="margin:0;padding:24px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#0f172a">
  <table width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px">
    <tr><td style="padding:28px">
      <img src="{{companyLogo}}" alt="{{companyName}}" height="40" style="display:block;max-height:40px;width:auto;max-width:160px;margin:0 0 14px;border:0;object-fit:contain" />
      <p style="margin:0 0 12px;font-size:12px;letter-spacing:0.08em;text-transform:uppercase;color:#0d9488;font-weight:600">{{companyName}}</p>
      <h1 style="margin:0 0 16px;font-size:20px">Hello {{tenantName}}</h1>
      <p style="margin:0;line-height:1.6;color:#334155">Write your message here. Amount: <strong>{{amount}}</strong>.</p>
    </td></tr>
  </table>
</body>
</html>`,
  isDefault: false,
  isActive: false,
});

function applyMerge(template: string, key: string, value: string): string {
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

const URL_MERGE_KEYS = new Set([
  "companyLogo",
  "platformLogo",
  "developerLogo",
  "loginUrl",
]);

/** Remove <img> tags whose src is empty/whitespace after merge. */
function stripEmptySrcImages(html: string): string {
  return html.replace(/<img\b[^>]*\bsrc=(["'])\s*\1[^>]*>/gi, "");
}

function companyInitials(name: string): string {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
  return initials || "?";
}

type PreviewCompany = {
  companyName: string;
  email?: string;
  phone?: string;
  address?: string;
  logoUrl?: string;
};

function localPreview(
  subject: string,
  htmlBody: string,
  type: EmailTemplateType,
  company: PreviewCompany,
): { subject: string; htmlBody: string } {
  const year = String(new Date().getFullYear());
  const companyName = company.companyName.trim() || "Your company";
  const vars: Record<string, string> = {
    companyName,
    company: companyName,
    platformName: companyName,
    companyEmail: company.email?.trim() || "",
    companyPhone: company.phone?.trim() || "",
    companyAddress: company.address?.trim() || "",
    companyLogo: safeImageSrc(company.logoUrl) || "",
    tenantName: "Amina Hassan",
    name: "Amina Hassan",
    amount: formatMoney(1250),
    totalAmount: formatMoney(2500),
    paidAmount: formatMoney(1250),
    remainingBalance: formatMoney(type === "RECEIPT" ? 0 : 1250),
    balance: formatMoney(type === "RECEIPT" ? 0 : 1250),
    invoiceNumber: "INV-26-4829",
    receiptNumber: "RCP-2026-0188",
    dueDate: "Aug 15, 2026",
    paymentDate: "Aug 2, 2026",
    date: "Aug 15, 2026",
    unitLabel: "Unit 4B",
    unit: "Unit 4B",
    property: "Horizon Residences",
    periodLabel: "Aug 1, 2026 – Aug 31, 2026",
    period: "Aug 1, 2026 – Aug 31, 2026",
    notes:
      type === "OTHER"
        ? "Please note our office will be closed next Friday."
        : "",
    year,
  };

  let sub = subject;
  let html = htmlBody;
  for (const [key, raw] of Object.entries(vars)) {
    const value = URL_MERGE_KEYS.has(key)
      ? decodeHtmlEntities(raw)
      : escapeHtml(raw);
    sub = applyMerge(sub, key, value);
    html = applyMerge(html, key, value);
  }
  if (!vars.notes.trim()) {
    html = html
      .replace(/<div[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/div>/gi, "")
      .replace(/<p[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/p>/gi, "")
      .replace(/<tr[^>]*\bdata-if=["']notes["'][^>]*>[\s\S]*?<\/tr>/gi, "");
  }
  html = html.replace(/\{\{\s*[\w.]+\s*\}\}/g, "");
  return { subject: sub.replace(/\{\{\s*[\w.]+\s*\}\}/g, ""), htmlBody: stripEmptySrcImages(html) };
}

async function fetchTemplates(): Promise<ListResponse> {
  const res = await apiFetch<ListResponse>(
    "/api/v1/admin/settings/email-templates",
  );
  if (!res.success || !res.data) {
    throw new Error(formatApiError(res.error) || "Failed to load templates");
  }
  return res.data;
}

const FALLBACK_PLACEHOLDERS = [
  "companyName",
  "companyLogo",
  "tenantName",
  "amount",
  "invoiceNumber",
  "receiptNumber",
  "dueDate",
  "unitLabel",
  "year",
];

export function EmailTemplatesPage() {
  const queryClient = useQueryClient();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const {
    companyName,
    logoUrl,
    email: companyEmail,
    phone: companyPhone,
    address: companyAddress,
  } = useCompanyBranding();
  const htmlRef = useRef<HTMLTextAreaElement>(null);
  const [typeTab, setTypeTab] = useState<EmailTemplateType>("INVOICE");
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [workspaceView, setWorkspaceView] = useState<"code" | "preview">(
    "preview",
  );
  const [activateTarget, setActivateTarget] = useState<EmailTemplate | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<EmailTemplate | null>(null);
  const [placeholderSelectKey, setPlaceholderSelectKey] = useState(0);

  const { data, isLoading, error } = useQuery({
    queryKey: QUERY_KEY,
    queryFn: fetchTemplates,
  });

  const templates = data?.templates ?? [];
  const placeholders = data?.placeholders ?? [];

  const filtered = useMemo(
    () => templates.filter((t) => t.type === typeTab),
    [templates, typeTab],
  );

  const previewCompany = useMemo<PreviewCompany>(
    () => ({
      companyName,
      email: companyEmail,
      phone: companyPhone,
      address: companyAddress,
      logoUrl,
    }),
    [companyName, companyEmail, companyPhone, companyAddress, logoUrl],
  );

  const preview = useMemo(() => {
    if (!editor) return null;
    return localPreview(
      editor.subject,
      editor.htmlBody,
      editor.type,
      previewCompany,
    );
  }, [editor, previewCompany]);

  useEffect(() => {
    if (!editor && filtered.length > 0) {
      const active = filtered.find((t) => t.isActive) ?? filtered[0];
      setEditor({
        id: active.id,
        name: active.name,
        type: active.type,
        subject: active.subject,
        htmlBody: active.htmlBody,
        isDefault: active.isDefault,
        isActive: active.isActive,
      });
    }
  }, [filtered, editor]);

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: QUERY_KEY });

  const saveMutation = useMutation({
    mutationFn: async (state: EditorState) => {
      if (state.id) {
        const res = await apiFetch<EmailTemplate>(
          `/api/v1/admin/settings/email-templates/${state.id}`,
          {
            method: "PUT",
            body: JSON.stringify({
              name: state.name,
              subject: state.subject,
              htmlBody: state.htmlBody,
            }),
          },
        );
        if (!res.success || !res.data) {
          throw new Error(formatApiError(res.error) || "Failed to save");
        }
        return {
          row: res.data,
          message: res.message || "Email template updated",
        };
      }
      const res = await apiFetch<EmailTemplate>(
        "/api/v1/admin/settings/email-templates",
        {
          method: "POST",
          body: JSON.stringify({
            name: state.name,
            type: state.type,
            subject: state.subject,
            htmlBody: state.htmlBody,
          }),
        },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to create");
      }
      return {
        row: res.data,
        message: res.message || "Email template created",
      };
    },
    onSuccess: ({ row, message }) => {
      adminToast({ title: message });
      void invalidate();
      setEditor({
        id: row.id,
        name: row.name,
        type: row.type,
        subject: row.subject,
        htmlBody: row.htmlBody,
        isDefault: row.isDefault,
        isActive: row.isActive,
      });
    },
    onError: (err: Error) =>
      adminToast({ title: err.message, variant: "destructive" }),
  });

  const activateMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch<EmailTemplate>(
        `/api/v1/admin/settings/email-templates/${id}/activate`,
        { method: "POST" },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to activate");
      }
      return {
        row: res.data,
        message: res.message || "Template activated",
      };
    },
    onSuccess: ({ row, message }) => {
      adminToast({ title: message });
      setActivateTarget(null);
      void invalidate();
      setEditor((prev) =>
        prev
          ? {
              ...prev,
              isActive: prev.id === row.id,
            }
          : prev,
      );
    },
    onError: (err: Error) =>
      adminToast({ title: err.message, variant: "destructive" }),
  });

  const restoreMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch<EmailTemplate>(
        `/api/v1/admin/settings/email-templates/${id}/restore-default`,
        { method: "POST" },
      );
      if (!res.success || !res.data) {
        throw new Error(formatApiError(res.error) || "Failed to restore");
      }
      return {
        row: res.data,
        message: res.message || "Default template restored",
      };
    },
    onSuccess: ({ row, message }) => {
      adminToast({ title: message });
      void invalidate();
      setEditor({
        id: row.id,
        name: row.name,
        type: row.type,
        subject: row.subject,
        htmlBody: row.htmlBody,
        isDefault: row.isDefault,
        isActive: row.isActive,
      });
    },
    onError: (err: Error) =>
      adminToast({ title: err.message, variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(
        `/api/v1/admin/settings/email-templates/${id}`,
        { method: "DELETE" },
      );
      if (!res.success) {
        throw new Error(formatApiError(res.error) || "Failed to delete");
      }
      return { message: res.message || "Email template deleted" };
    },
    onSuccess: ({ message }) => {
      adminToast({ title: message });
      setDeleteTarget(null);
      setEditor(null);
      void invalidate();
    },
    onError: (err: Error) =>
      adminToast({ title: err.message, variant: "destructive" }),
  });

  const selectTemplate = (t: EmailTemplate) => {
    setEditor({
      id: t.id,
      name: t.name,
      type: t.type,
      subject: t.subject,
      htmlBody: t.htmlBody,
      isDefault: t.isDefault,
      isActive: t.isActive,
    });
    setWorkspaceView("preview");
  };

  const startCreate = () => {
    setEditor(EMPTY_EDITOR(typeTab));
    setWorkspaceView("code");
  };

  const handleTemplateSelect = (value: string) => {
    if (value === NEW_TEMPLATE_VALUE) {
      startCreate();
      return;
    }
    const t = filtered.find((x) => x.id === value);
    if (t) selectTemplate(t);
  };

  const insertPlaceholder = (key: string) => {
    if (!editor) return;
    const token = `{{${key}}}`;
    const el = htmlRef.current;

    if (workspaceView === "code" && el) {
      const start = el.selectionStart ?? editor.htmlBody.length;
      const end = el.selectionEnd ?? start;
      const next =
        editor.htmlBody.slice(0, start) + token + editor.htmlBody.slice(end);
      setEditor({ ...editor, htmlBody: next });
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + token.length;
        el.setSelectionRange(pos, pos);
      });
    } else {
      setEditor({ ...editor, htmlBody: editor.htmlBody + token });
      void navigator.clipboard?.writeText(token);
    }

    adminToast({ title: `Inserted ${token}` });
    setPlaceholderSelectKey((k) => k + 1);
  };

  const handleRestore = async () => {
    if (!editor?.id || !editor.isDefault) return;
    const ok = await confirm({
      title: "Restore default?",
      description:
        "This replaces the subject and HTML with the built-in professional default. Your edits to this default template will be lost.",
      confirmLabel: "Restore default",
      tone: "warning",
    });
    if (ok) restoreMutation.mutate(editor.id);
  };

  const placeholderList =
    placeholders.length > 0 ? placeholders : FALLBACK_PLACEHOLDERS;

  const canSave =
    Boolean(editor?.name.trim()) &&
    Boolean(editor?.subject.trim()) &&
    Boolean(editor?.htmlBody.trim());

  const templateSelectValue = editor?.id
    ? editor.id
    : editor
      ? NEW_TEMPLATE_VALUE
      : undefined;

  return (
    <div className="w-full max-w-none space-y-6 pb-10">
      {confirmDialog}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-3">
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="-ml-2 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            <Link href="/dashboard/admin/settings">
              <ArrowLeft className="mr-1.5 h-4 w-4" />
              Back to settings
            </Link>
          </Button>
          <div className="flex flex-wrap items-center gap-3.5">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-900 text-white shadow-sm ring-1 ring-slate-900/10">
              <Mail className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                Email templates
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                Design HTML emails for invoices, receipts, and notices. One
                active template per type.
              </p>
            </div>
            <div className="ml-0 flex items-center gap-2.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 shadow-sm sm:ml-2">
              {logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={logoUrl}
                  alt={companyName}
                  className="h-6 w-6 shrink-0 rounded-md bg-slate-50 object-contain ring-1 ring-slate-200"
                />
              ) : (
                <div
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-900 text-[10px] font-bold text-white"
                  aria-hidden
                >
                  {companyInitials(companyName)}
                </div>
              )}
              <span className="max-w-40 truncate text-xs font-medium text-slate-700 sm:max-w-56">
                {companyName}
              </span>
            </div>
          </div>
        </div>
      </header>

      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {(error as Error).message || "Failed to load templates"}
          </AlertDescription>
        </Alert>
      )}

      <Tabs
        value={typeTab}
        onValueChange={(v) => {
          setTypeTab(v as EmailTemplateType);
          setEditor(null);
        }}
        className="gap-0"
      >
        <div className="border-b border-slate-200">
          <TabsList className="h-auto w-full justify-start gap-0 rounded-none bg-transparent p-0">
            {(Object.keys(TYPE_META) as EmailTemplateType[]).map((key) => {
              const meta = TYPE_META[key];
              const Icon = meta.icon;
              const hasActive = templates.some(
                (t) => t.type === key && t.isActive,
              );
              return (
                <TabsTrigger
                  key={key}
                  value={key}
                  className={cn(
                    "relative h-auto flex-none rounded-none border-0 bg-transparent px-5 py-3.5 text-sm font-medium shadow-none",
                    "text-slate-500 hover:bg-slate-100/70 hover:text-slate-800",
                    "focus-visible:ring-2 focus-visible:ring-slate-400/40",
                    "data-[state=active]:bg-transparent data-[state=active]:text-slate-900 data-[state=active]:shadow-none",
                    "data-[state=active]:font-semibold",
                    "after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-transparent after:transition-colors",
                    "data-[state=active]:after:bg-slate-900",
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {meta.label}
                  {hasActive && (
                    <span
                      className="ml-0.5 h-1.5 w-1.5 rounded-full bg-teal-500"
                      aria-label="Has active template"
                    />
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>

        {(Object.keys(TYPE_META) as EmailTemplateType[]).map((key) => (
          <TabsContent
            key={key}
            value={key}
            className="mt-0 animate-in fade-in-0 duration-200"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-100 py-4">
              <p className="text-sm text-slate-600">
                <span className="font-medium text-slate-900">
                  {TYPE_META[key].description}.
                </span>{" "}
                The active template is used for {TYPE_META[key].sendLabel}. If
                none is active, the built-in fallback is used.
              </p>
            </div>

            {isLoading ? (
              <div className="flex min-h-[40vh] items-center justify-center gap-2 text-slate-500">
                <Loader2 className="h-5 w-5 animate-spin" />
                Loading templates…
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                {/* Template picker + actions */}
                <div className="flex flex-wrap items-end gap-3">
                  <div className="min-w-[16rem] flex-1 space-y-1.5 sm:max-w-sm">
                    <Label htmlFor="tpl-select">Template</Label>
                    <Select
                      value={templateSelectValue}
                      onValueChange={handleTemplateSelect}
                    >
                      <SelectTrigger
                        id="tpl-select"
                        className="border-slate-200 bg-white from-white to-white focus:ring-slate-400"
                      >
                        <SelectValue placeholder="Select a template…" />
                      </SelectTrigger>
                      <SelectContent>
                        {filtered.map((t) => (
                          <SelectItem key={t.id} value={t.id}>
                            <span className="flex items-center gap-2">
                              <span className="truncate">{t.name}</span>
                              {t.isActive && (
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-teal-600">
                                  Active
                                </span>
                              )}
                            </span>
                          </SelectItem>
                        ))}
                        {editor && !editor.id && (
                          <SelectItem value={NEW_TEMPLATE_VALUE}>
                            New template (unsaved)
                          </SelectItem>
                        )}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="gap-1.5 bg-slate-900 hover:bg-slate-800"
                      onClick={startCreate}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New
                    </Button>
                    {editor?.id && !editor.isActive && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => {
                          const t = filtered.find((x) => x.id === editor.id);
                          if (t) setActivateTarget(t);
                        }}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Set active
                      </Button>
                    )}
                    {editor?.isDefault && editor.id && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                        onClick={() => void handleRestore()}
                        disabled={restoreMutation.isPending}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Restore default
                      </Button>
                    )}
                    {editor?.id && !editor.isDefault && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="gap-1.5 text-red-600 hover:bg-red-50 hover:text-red-700"
                        onClick={() => {
                          const t = filtered.find((x) => x.id === editor.id);
                          if (t) setDeleteTarget(t);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Delete
                      </Button>
                    )}
                    {editor && (
                      <Button
                        size="sm"
                        className="gap-1.5 bg-slate-900 hover:bg-slate-800"
                        disabled={saveMutation.isPending || !canSave}
                        onClick={() => saveMutation.mutate(editor)}
                      >
                        {saveMutation.isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Save className="h-3.5 w-3.5" />
                        )}
                        Save
                      </Button>
                    )}
                  </div>
                </div>

                {editor ? (
                  <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold text-slate-900">
                            {editor.id ? "Edit template" : "New template"}
                          </h2>
                          {editor.isActive && (
                            <Badge className="bg-teal-600 text-[10px] hover:bg-teal-600">
                              Active
                            </Badge>
                          )}
                        </div>
                        <p className="mt-0.5 text-xs text-slate-500">
                          Edit HTML with{" "}
                          <code className="rounded bg-slate-200/70 px-1 py-0.5 font-mono text-[11px] text-slate-700">
                            {"{{placeholders}}"}
                          </code>
                          . Preview updates as you type.
                        </p>
                      </div>
                    </div>

                    <div className="space-y-5 p-5 lg:p-6">
                      <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]">
                        <div className="space-y-2">
                          <Label htmlFor="tpl-name">Name</Label>
                          <Input
                            id="tpl-name"
                            value={editor.name}
                            onChange={(e) =>
                              setEditor({ ...editor, name: e.target.value })
                            }
                            placeholder="e.g. Friendly invoice reminder"
                          />
                        </div>
                        <div className="space-y-2">
                          <Label htmlFor="tpl-subject">Subject</Label>
                          <Input
                            id="tpl-subject"
                            value={editor.subject}
                            onChange={(e) =>
                              setEditor({
                                ...editor,
                                subject: e.target.value,
                              })
                            }
                            placeholder="Payment reminder — {{invoiceNumber}}"
                            className="font-mono text-sm"
                          />
                        </div>
                        <div className="space-y-2 sm:min-w-48">
                          <Label htmlFor="tpl-placeholder">Placeholder</Label>
                          <Select
                            key={placeholderSelectKey}
                            onValueChange={insertPlaceholder}
                          >
                            <SelectTrigger
                              id="tpl-placeholder"
                              className="border-slate-200 bg-white from-white to-white focus:ring-slate-400"
                            >
                              <SelectValue placeholder="Insert placeholder…" />
                            </SelectTrigger>
                            <SelectContent>
                              {placeholderList.map((p) => (
                                <SelectItem key={p} value={p}>
                                  <span className="font-mono text-xs">{`{{${p}}}`}</span>
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>

                      {/* Preview or code — full width, toggle in panel corner */}
                      <div className="relative min-h-130 overflow-hidden rounded-xl border border-slate-200 lg:min-h-140">
                        <div className="absolute right-2 top-2 z-10">
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="h-8 w-8 border-slate-200 bg-white/95 text-slate-700 shadow-sm backdrop-blur-sm hover:bg-white hover:text-slate-900"
                            aria-label={
                              workspaceView === "preview"
                                ? "Switch to code"
                                : "Switch to preview"
                            }
                            title={
                              workspaceView === "preview"
                                ? "View code"
                                : "View preview"
                            }
                            onClick={() =>
                              setWorkspaceView((v) =>
                                v === "preview" ? "code" : "preview",
                              )
                            }
                          >
                            {workspaceView === "preview" ? (
                              <Code2 className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </Button>
                        </div>

                        {workspaceView === "code" ? (
                          <div className="flex min-h-0 flex-col">
                            <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-3.5 py-2 pr-12">
                              <Code2 className="h-3.5 w-3.5 text-slate-500" />
                              <span className="text-xs font-semibold text-slate-700">
                                HTML
                              </span>
                            </div>
                            <Textarea
                              ref={htmlRef}
                              id="tpl-html"
                              value={editor.htmlBody}
                              onChange={(e) =>
                                setEditor({
                                  ...editor,
                                  htmlBody: e.target.value,
                                })
                              }
                              className="min-h-120 flex-1 resize-none rounded-none border-0 bg-slate-900 font-mono text-xs leading-relaxed text-slate-100 focus-visible:ring-0 focus-visible:ring-offset-0 lg:min-h-130"
                              spellCheck={false}
                            />
                          </div>
                        ) : (
                          <div className="flex min-h-0 flex-col bg-slate-100/80">
                            <div className="flex items-center gap-2 border-b border-slate-200 bg-white px-3.5 py-2 pr-12">
                              <Eye className="h-3.5 w-3.5 text-slate-500" />
                              <span className="text-xs font-semibold text-slate-700">
                                Preview
                              </span>
                            </div>
                            <div className="border-b border-slate-200 bg-white px-3.5 py-2.5 text-xs text-slate-500">
                              Subject:{" "}
                              <span className="font-medium text-slate-800">
                                {preview?.subject || "—"}
                              </span>
                            </div>
                            <iframe
                              title="Email preview"
                              sandbox=""
                              srcDoc={preview?.htmlBody || ""}
                              className="min-h-110 w-full flex-1 bg-white lg:min-h-120"
                            />
                          </div>
                        )}
                      </div>

                      <Alert className="border-slate-200 bg-slate-50/80">
                        <Info className="h-4 w-4 text-slate-600" />
                        <AlertDescription className="text-slate-600">
                          Invoice and receipt sends use the{" "}
                          <strong className="text-slate-800">active</strong>{" "}
                          template automatically. Admins can still tweak the
                          message in the send dialog before sending.
                        </AlertDescription>
                      </Alert>
                    </div>
                  </section>
                ) : (
                  <div className="flex min-h-[50vh] flex-col items-center justify-center rounded-2xl border border-dashed border-slate-200 bg-white px-6 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-400">
                      <Mail className="h-5 w-5" />
                    </div>
                    <p className="mt-4 text-sm font-medium text-slate-700">
                      {filtered.length === 0
                        ? "No templates yet"
                        : "Select a template or create a new one"}
                    </p>
                    <p className="mt-1 max-w-sm text-xs text-slate-500">
                      {filtered.length === 0
                        ? "Defaults seed automatically on first visit, or create one for this type."
                        : "Pick a template above, or start a blank template for this type."}
                    </p>
                    <Button
                      size="sm"
                      className="mt-4 gap-1.5 bg-slate-900 hover:bg-slate-800"
                      onClick={startCreate}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      New template
                    </Button>
                  </div>
                )}
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>

      <ConfirmActionDialog
        open={Boolean(activateTarget)}
        onOpenChange={(open) => {
          if (!open) setActivateTarget(null);
        }}
        title="Set as active template?"
        description={
          activateTarget ? (
            <p>
              “{activateTarget.name}” will become the active{" "}
              <strong>{activateTarget.type.toLowerCase()}</strong> email
              template. Other templates of this type will be deactivated.
            </p>
          ) : null
        }
        confirmLabel="Set active"
        tone="default"
        loading={activateMutation.isPending}
        preventAutoClose
        onConfirm={() => {
          if (activateTarget) activateMutation.mutate(activateTarget.id);
        }}
      />

      <ConfirmActionDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
        title="Delete template?"
        description={
          deleteTarget ? (
            <p>
              Permanently delete “{deleteTarget.name}”? This cannot be undone.
            </p>
          ) : null
        }
        confirmLabel="Delete"
        tone="destructive"
        loading={deleteMutation.isPending}
        preventAutoClose
        onConfirm={() => {
          if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
        }}
      />
    </div>
  );
}
