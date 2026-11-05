"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";

import { OwnerInvoicePdfTemplate } from "@/components/pdf-html/OwnerInvoicePdfTemplate";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import {
  generateMultiPagePdfFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "@/components/pdf-html/generatePdf";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import type { OwnerInvoiceDetail } from "@/lib/owner-invoices";
import {
  fetchOwnerInvoiceDetail,
  ownerInvoiceDetailKey,
  ownerPdfContextEndpoint,
} from "./owner-invoice-queries";

/**
 * Icon-only "Download PDF" for a list row. List rows carry no lines, so the
 * Owner Invoice is fetched on click, mounted off-screen, then rendered to PDF
 * (same pipeline as DownloadOwnerInvoicePdfButton).
 */
export function OwnerInvoiceRowPdfButton({
  invoiceId,
  readOnly = false,
  className,
  label = "Download PDF",
}: {
  invoiceId: string;
  readOnly?: boolean;
  className?: string;
  label?: string;
}) {
  const queryClient = useQueryClient();
  const { context, isLoading: contextLoading } = useCompanyPdfContext(
    ownerPdfContextEndpoint(readOnly),
  );
  const templateRef = useRef<HTMLDivElement>(null);
  const [invoice, setInvoice] = useState<OwnerInvoiceDetail | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!pending || !invoice || contextLoading) return;
    let cancelled = false;
    // Let the off-screen template paint before capturing it.
    const frame = window.requestAnimationFrame(async () => {
      try {
        if (!templateRef.current) throw new Error("The template has not finished mounting. Try again.");
        await generateMultiPagePdfFromElement({
          filename: safePdfFilename(invoice.invoiceNumber, "Owner-Invoice"),
          element: templateRef.current,
        });
        if (!cancelled) adminToast({ title: "PDF downloaded" });
      } catch (error) {
        console.error("Owner invoice PDF download failed:", error);
        adminToast({
          title: "PDF download failed",
          description: error instanceof Error ? error.message : "Could not generate PDF",
          variant: "destructive",
        });
      } finally {
        if (!cancelled) {
          setPending(false);
          setInvoice(null);
        }
      }
    });
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(frame);
    };
  }, [pending, invoice, contextLoading]);

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (pending) return;
    setPending(true);
    try {
      const detail = await queryClient.fetchQuery({
        queryKey: ownerInvoiceDetailKey(invoiceId, readOnly),
        queryFn: () => fetchOwnerInvoiceDetail(invoiceId, readOnly),
        staleTime: 15 * 1000,
      });
      setInvoice(detail);
    } catch (error) {
      setPending(false);
      adminToast({
        title: "PDF download failed",
        description: error instanceof Error ? error.message : "Could not load the owner invoice",
        variant: "destructive",
      });
    }
  };

  return (
    <>
      <button
        type="button"
        title={label}
        aria-label={label}
        disabled={pending}
        onClick={handleClick}
        className={cn(
          "inline-flex h-7 w-7 items-center justify-center rounded-md bg-indigo-500 text-white shadow-sm transition-colors hover:bg-indigo-600 hover:shadow-md active:scale-95 disabled:opacity-70",
          className,
        )}
      >
        {pending ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Download className="h-3.5 w-3.5" strokeWidth={2.25} />
        )}
      </button>
      {invoice && (
        <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
          <OwnerInvoicePdfTemplate ref={templateRef} invoice={invoice} context={context} />
        </div>
      )}
    </>
  );
}
