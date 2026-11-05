"use client";

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";

import { UnitUtilityStatementPdfTemplate } from "./UnitUtilityStatementPdfTemplate";
import { useUtilityPdfContext } from "./useUtilityPdfContext";
import {
  generatePdfFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "./generatePdf";
import type { UnitPendingBillsStatement } from "@/app/dashboard/utility/_components/units/types";
import { formatUnitReference } from "@/lib/format-unit-label";

type Props = {
  statement: UnitPendingBillsStatement;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "ghost" | "secondary";
};

export function DownloadUnitUtilityStatementPdfButton({
  statement,
  label = "Download PDF",
  className,
  size = "sm",
  variant = "outline",
}: Props) {
  const { context } = useUtilityPdfContext();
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
          `${formatUnitReference(statement.unit.unitNumber)}-Utilities`,
          "Statement",
        ),
        element: templateRef.current,
      });
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("Unit utility statement PDF download failed:", error);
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
        size={size}
        className={cn(className)}
        disabled={loading}
        onClick={handleDownload}
      >
        {loading ? (
          <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
        ) : (
          <Download className="mr-1.5 h-4 w-4" />
        )}
        {label}
      </Button>

      <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
        <UnitUtilityStatementPdfTemplate
          ref={templateRef}
          statement={statement}
          context={context}
        />
      </div>
    </>
  );
}
