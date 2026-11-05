"use client";

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import type { OwnerInvoicePayment } from "@/lib/owner-invoices";

import { OwnerReceiptPdfTemplate } from "./OwnerReceiptPdfTemplate";
import { useCompanyPdfContext } from "./useCompanyPdfContext";
import {
  generateMultiPagePdfFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "./generatePdf";

type Props = {
  payment: OwnerInvoicePayment;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "ghost" | "secondary";
  iconOnly?: boolean;
  /** PDF branding endpoint; the Owner portal passes OWNER_PORTAL_API.pdfContext. */
  pdfContextEndpoint?: string;
};

/** Renders the Owner Receipt template off-screen and downloads it as an A4 PDF. */
export function DownloadOwnerReceiptPdfButton({
  payment,
  label = "Download PDF",
  className,
  size = "sm",
  variant = "outline",
  iconOnly = false,
  pdfContextEndpoint,
}: Props) {
  const { context } = useCompanyPdfContext(pdfContextEndpoint);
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
      await generateMultiPagePdfFromElement({
        filename: safePdfFilename(payment.receiptNumber, "Owner-Receipt"),
        element: templateRef.current,
      });
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("Owner receipt PDF download failed:", error);
      adminToast({
        title: "PDF download failed",
        description: error instanceof Error ? error.message : "Could not generate PDF",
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
          <Loader2 className={cn("h-4 w-4 animate-spin", iconOnly ? "" : "mr-1.5")} />
        ) : (
          <Download className={cn("h-4 w-4", iconOnly ? "" : "mr-1.5")} />
        )}
        {!iconOnly && label}
      </Button>

      {/* Off-screen template — must paint (no z-index:-1) for html2canvas. */}
      <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
        <OwnerReceiptPdfTemplate ref={templateRef} payment={payment} context={context} />
      </div>
    </>
  );
}
