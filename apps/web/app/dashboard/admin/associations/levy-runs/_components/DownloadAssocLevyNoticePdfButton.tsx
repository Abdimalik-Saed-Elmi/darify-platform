// Follows: components/pdf-html/DownloadAssocOwnerStatementPdfButton.tsx (catalogue row 10): the same button, with the
// levy notice template and the file name "{association}-{levy number}". Local copy: a new file in components/pdf-html
// would be a new pattern.
"use client";

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import type { LevyNoticePrintable } from "@/lib/association-levy-documents";
import { AssocLevyNoticePdfTemplate } from "@/components/pdf-html/AssocLevyNoticePdfTemplate";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import {
  generatePdfFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "@/components/pdf-html/generatePdf";

/** Renders the levy notice off-screen and downloads it as an A4 PDF (the owner statement's path). */
export function DownloadAssocLevyNoticePdfButton({ notice }: { notice: LevyNoticePrintable }) {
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
        filename: safePdfFilename(`${notice.association.name}-${notice.levy.levyNumber}`, "Levy-Notice"),
        element: templateRef.current,
      });
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("Levy notice PDF download failed:", error);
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
      <Button type="button" variant="outline" size="sm" disabled={loading} onClick={handleDownload}>
        {loading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
        Download PDF
      </Button>

      <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
        <AssocLevyNoticePdfTemplate ref={templateRef} notice={notice} context={context} />
      </div>
    </>
  );
}
