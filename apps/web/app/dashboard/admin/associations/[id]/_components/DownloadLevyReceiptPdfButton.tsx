"use client";

// Follows: components/pdf-html/DownloadAssocOwnerStatementPdfButton.tsx (catalogue rows 10 and 12; pattern 19)
// A local copy, because a new file in components/pdf-html would be a new pattern. Renders the existing
// AssocLevyReceiptPdfTemplate off-screen and downloads it as an A4 PDF.

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import type { LevyReceiptPrintable } from "@/lib/association-levy-documents";
import { AssocLevyReceiptPdfTemplate } from "@/components/pdf-html";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import { generatePdfFromElement, PDF_OFFSCREEN_MOUNT_STYLE, safePdfFilename } from "@/components/pdf-html/generatePdf";

type Props = {
  receipt: LevyReceiptPrintable;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "ghost" | "secondary";
};

export function DownloadLevyReceiptPdfButton({ receipt, label = "Download PDF", className, size = "sm", variant = "outline" }: Props) {
  const { context } = useCompanyPdfContext();
  const templateRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);

  const handleDownload = async () => {
    if (!templateRef.current) {
      adminToast({ title: "PDF unavailable", description: "The template has not finished mounting. Try again.", variant: "destructive" });
      return;
    }
    setLoading(true);
    try {
      await generatePdfFromElement({
        filename: safePdfFilename(`${receipt.association.name}-${receipt.receipt.receiptNumber}`, "Levy-Receipt"),
        element: templateRef.current,
      });
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("Levy receipt PDF download failed:", error);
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
      <Button type="button" variant={variant} size={size} className={cn(className)} disabled={loading} onClick={handleDownload}>
        {loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
        {label}
      </Button>

      <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
        <AssocLevyReceiptPdfTemplate ref={templateRef} receipt={receipt} context={context} />
      </div>
    </>
  );
}
