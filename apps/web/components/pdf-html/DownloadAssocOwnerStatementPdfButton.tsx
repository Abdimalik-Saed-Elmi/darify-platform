"use client";

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";
import type { AssocOwnerStatement } from "@/lib/association-statements";

import { AssocOwnerStatementPdfTemplate } from "./AssocOwnerStatementPdfTemplate";
import { useCompanyPdfContext } from "./useCompanyPdfContext";
import {
  generatePdfFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "./generatePdf";

type Props = {
  statement: AssocOwnerStatement;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "ghost" | "secondary";
};

/** Renders the association owner statement off-screen and downloads it as an A4 PDF (the utility statement's path). */
export function DownloadAssocOwnerStatementPdfButton({
  statement,
  label = "Download PDF",
  className,
  size = "sm",
  variant = "outline",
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
        filename: safePdfFilename(
          `${statement.association.name}-${statement.owner.name}-${statement.period.to.slice(0, 7)}`,
          "Owner-Statement",
        ),
        element: templateRef.current,
      });
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("Association owner statement PDF download failed:", error);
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
        <AssocOwnerStatementPdfTemplate ref={templateRef} statement={statement} context={context} />
      </div>
    </>
  );
}
