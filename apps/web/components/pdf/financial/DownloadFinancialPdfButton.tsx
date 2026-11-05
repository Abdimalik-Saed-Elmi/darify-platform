"use client";

import { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminToast } from "@/lib/admin-toast";
import { createPdfBlob } from "@/components/pdf";
import { cn } from "@/lib/utils";

type Props = {
  filename: string;
  label?: string;
  className?: string;
  size?: "default" | "sm" | "lg" | "icon";
  variant?: "default" | "outline" | "ghost" | "secondary";
  getDocument: () => Promise<React.ReactElement>;
};

export function DownloadFinancialPdfButton({
  filename,
  label = "Download PDF",
  className,
  size = "sm",
  variant = "outline",
  getDocument,
}: Props) {
  const [loading, setLoading] = useState(false);

  const handleDownload = async () => {
    setLoading(true);
    try {
      const document = await getDocument();
      const blob = await createPdfBlob(document);
      const url = URL.createObjectURL(blob);
      const anchor = window.document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      anchor.click();
      URL.revokeObjectURL(url);
      adminToast({ title: "PDF downloaded" });
    } catch (error) {
      console.error("PDF download failed:", error);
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
  );
}
