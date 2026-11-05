"use client";

import type { ElementType } from "react";
import {
  Brush,
  Eye,
  FileText,
  Globe,
  Info,
  Mail,
  Phone,
  Receipt,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

import { InvoicePdfTemplate, type InvoicePdfData } from "./InvoicePdfTemplate";
import { PaymentReceiptPdfTemplate } from "./PaymentReceiptPdfTemplate";
import { PdfPreviewSurface } from "./PdfPreviewSurface";
import type { CompanyPdfContext } from "./types";
import {
  PdfDocumentHeaderPreview,
  resolvePdfSubtitleState,
} from "./shared/PdfDocumentHeaderPreview";
import type { FinancialPaymentDetail } from "@/app/dashboard/admin/financial/_components/types";

type PreviewTab = "invoice" | "receipt";

type Props = {
  context: CompanyPdfContext;
  previewTab: PreviewTab;
  onPreviewTabChange: (tab: PreviewTab) => void;
  invoice: InvoicePdfData;
  payment: FinancialPaymentDetail;
  hasUnsavedChanges?: boolean;
};

const SUBTITLE_CHIP: Record<
  ReturnType<typeof resolvePdfSubtitleState>,
  { label: string; className: string }
> = {
  shown: {
    label: "Bio under company name",
    className: "border-teal-200 bg-teal-50 text-teal-800",
  },
  hidden: {
    label: "Tagline hidden",
    className: "border-slate-200 bg-slate-50 text-slate-600",
  },
  empty: {
    label: "No bio set",
    className: "border-slate-200 bg-white text-slate-500",
  },
};

export function PdfSettingsStudioPanel({
  context,
  previewTab,
  onPreviewTabChange,
  invoice,
  payment,
  hasUnsavedChanges,
}: Props) {
  const subtitleState = resolvePdfSubtitleState(context);
  const documentLabel = previewTab === "invoice" ? "INVOICE" : "RECEIPT";
  const pageLabel =
    previewTab === "invoice"
      ? "A4 invoice · 210 × 297 mm"
      : "A4 receipt · 210 × 297 mm";

  return (
    <div className="space-y-3 xl:sticky xl:top-4 xl:self-start">
      <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <header className="flex items-start justify-between gap-3 border-b border-slate-100 bg-linear-to-r from-teal-50/70 to-white px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-linear-to-br from-teal-700 to-teal-500 text-white shadow-sm">
              <Eye className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Document studio
                </h2>
                <Badge className="border-teal-200 bg-teal-50 text-teal-800 hover:bg-teal-50">
                  <span className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-teal-500" />
                  Live
                </Badge>
              </div>
              <p className="mt-0.5 truncate text-xs text-slate-500">
                Sample data · same template as real invoices and receipts
              </p>
            </div>
          </div>
          {hasUnsavedChanges ? (
            <Badge
              variant="outline"
              className="shrink-0 border-amber-200 bg-amber-50 text-amber-800"
            >
              Unsaved
            </Badge>
          ) : null}
        </header>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-2 rounded-xl bg-slate-100 p-1">
            <StudioTabButton
              active={previewTab === "invoice"}
              icon={FileText}
              label="Invoice"
              onClick={() => onPreviewTabChange("invoice")}
            />
            <StudioTabButton
              active={previewTab === "receipt"}
              icon={Receipt}
              label="Receipt"
              onClick={() => onPreviewTabChange("receipt")}
            />
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-slate-400">
                Printed header
              </p>
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[10px] font-medium",
                  SUBTITLE_CHIP[subtitleState].className,
                )}
              >
                {SUBTITLE_CHIP[subtitleState].label}
              </span>
            </div>
            <PdfDocumentHeaderPreview
              context={context}
              documentLabel={documentLabel}
            />
          </div>

          <PdfPreviewSurface
            variant="studio"
            zoom={0.55}
            maxHeight="min(68vh, 760px)"
            pageLabel={pageLabel}
          >
            {previewTab === "invoice" ? (
              <InvoicePdfTemplate invoice={invoice} context={context} />
            ) : (
              <PaymentReceiptPdfTemplate payment={payment} context={context} />
            )}
          </PdfPreviewSurface>

          <div className="flex flex-wrap gap-2">
            <PreviewChip icon={Mail} label={context.contact.email ?? "No email"} />
            <PreviewChip icon={Phone} label={context.contact.phone ?? "No phone"} />
            <PreviewChip
              icon={Globe}
              label={context.contact.website ?? "No website"}
            />
            <PreviewChip
              icon={Brush}
              label={context.brandColor}
              swatch={context.brandColor}
            />
            <PreviewChip
              icon={FileText}
              label={`${context.logoWidth}×${context.logoHeight} px logo`}
            />
          </div>
        </div>
      </section>

      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-xs leading-relaxed text-slate-500 shadow-sm">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
        <p>
          Preview updates as you edit. Save on the left to print these defaults
          on live invoices and receipts.
        </p>
      </div>
    </div>
  );
}

function StudioTabButton({
  active,
  icon: Icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ElementType;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
        active
          ? "bg-slate-900 text-white shadow-sm"
          : "text-slate-600 hover:text-slate-900",
      )}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}

function PreviewChip({
  icon: Icon,
  label,
  swatch,
}: {
  icon: ElementType;
  label: string;
  swatch?: string;
}) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full bg-slate-50 px-3 py-1 text-xs text-slate-600 ring-1 ring-slate-200">
      {swatch ? (
        <span
          className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-slate-200"
          style={{ backgroundColor: swatch }}
        />
      ) : (
        <Icon className="h-3 w-3 shrink-0 text-slate-400" />
      )}
      <span className="truncate">{label}</span>
    </span>
  );
}
