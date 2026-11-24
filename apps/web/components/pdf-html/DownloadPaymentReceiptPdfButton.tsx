"use client";

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { cn } from "@/lib/utils";

import { PaymentReceiptPdfTemplate } from "./PaymentReceiptPdfTemplate";
import { useCompanyPdfContext } from "./useCompanyPdfContext";
import {
  generatePdfFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "./generatePdf";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { FinancialPaymentDetail } from "@/app/dashboard/admin/financial/_components/types";

type Props = {
  /**
   * Either a fully populated detail (preferred when available) or just a
   * payment id; if only id is supplied, the button fetches the detail
   * lazily on click.
   */
  payment?: FinancialPaymentDetail;
  paymentId?: string;
  fallbackReceiptNumber?: string;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "ghost" | "secondary";
  iconOnly?: boolean;
};

export function DownloadPaymentReceiptPdfButton({
  payment,
  paymentId,
  fallbackReceiptNumber,
  label = "Download PDF",
  className,
  size = "sm",
  variant = "outline",
  iconOnly = false,
}: Props) {
  const { context } = useCompanyPdfContext();
  const templateRef = useRef<HTMLDivElement>(null);
  const [loading, setLoading] = useState(false);
  const [resolved, setResolved] = useState<FinancialPaymentDetail | null>(
    payment ?? null,
  );

  const handleDownload = async () => {
    setLoading(true);
    try {
      let detail = resolved ?? payment ?? null;
      if (!detail && paymentId) {
        const res = await apiFetch<FinancialPaymentDetail>(
          `/api/v1/admin/financial/payments/${paymentId}`,
        );
        if (!res.success || !res.data) {
          throw new Error(
            formatApiError(res.error) || "Failed to load payment",
          );
        }
        detail = res.data;
        setResolved(detail);
        // Allow off-screen template to mount with the new data.
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        await new Promise((r) => requestAnimationFrame(() => r(null)));
      }
      if (!detail) throw new Error("Payment not available");
      if (!templateRef.current) {
        throw new Error("Template not ready");
      }
      const receiptNumber = detail.receiptNumber || fallbackReceiptNumber || "receipt";
      await generatePdfFromElement({
        filename: safePdfFilename(receiptNumber, "Receipt"),
        element: templateRef.current,
      });
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("Receipt PDF download failed:", error);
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

      <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
        {resolved && (
          <PaymentReceiptPdfTemplate
            ref={templateRef}
            payment={resolved}
            context={context}
          />
        )}
      </div>
    </>
  );
}
