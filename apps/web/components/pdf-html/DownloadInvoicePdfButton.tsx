"use client";

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";

import {
  InvoicePdfTemplate,
  type InvoicePdfData,
} from "./InvoicePdfTemplate";
import { useCompanyPdfContext } from "./useCompanyPdfContext";
import {
  generatePdfFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "./generatePdf";

type Props = {
  invoice: InvoicePdfData;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "ghost" | "secondary";
  /** Render as just an icon button (e.g. inside a list-row toolbar). */
  iconOnly?: boolean;
};

/**
 * Download button that renders the HTML invoice template off-screen and
 * rasterizes it to a single-page A4 PDF using html2canvas-pro + jsPDF.
 */
export function DownloadInvoicePdfButton({
  invoice,
  label = "Download PDF",
  className,
  size = "sm",
  variant = "outline",
  iconOnly = false,
}: Props) {
  const { context } = useCompanyPdfContext();
  const templateRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);

  const handleDownload = async () => {
    if (!templateRef.current) {
      adminToast({
        title: "PDF unavailable",
        description: "The template has not finished mounting. Try again.",
        variant: "destructive",
      });
      return;
    }
    setLoading(true);
    try {
      await generatePdfFromElement({
        filename: safePdfFilename(invoice.invoiceNumber, "Invoice"),
        element: templateRef.current,
      });
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("Invoice PDF download failed:", error);
      adminToast({
        title: "PDF download failed",
        description:
          error instanceof Error ? error.message : "Could not generate PDF",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={iconOnly ? "icon" : size}
        className={cn(className)}
        disabled={loading}
        onClick={handleDownload}
        aria-label={iconOnly ? label : undefined}
      >
        {loading ? (
          <Loader2
            className={cn("h-4 w-4 animate-spin", iconOnly ? "" : "mr-1.5")}
          />
        ) : (
          <Download
            className={cn("h-4 w-4", iconOnly ? "" : "mr-1.5")}
          />
        )}
        {!iconOnly && label}
      </Button>

      {/* Off-screen template — must paint (no z-index:-1) for html2canvas. */}
      <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
        <InvoicePdfTemplate
          ref={templateRef}
          invoice={invoice}
          context={context}
        />
      </div>
    </>
  );
}
