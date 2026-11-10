// Follows: app/dashboard/admin/financial/invoices/_components/InvoiceDetailView.tsx:328-343,681-699 (catalogue row 10):
// the document shown on screen with Download PDF and Print buttons, and the same template again inside PrintRoot
// for window.print(). The template is components/pdf-html/AssocLevyNoticePdfTemplate.tsx (Brief 9), unchanged.
"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, Loader2, Printer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { LevyNoticePrintable } from "@/lib/association-levy-documents";
import { PrintRoot } from "@/components/print/PrintRoot";
import { AssocLevyNoticePdfTemplate } from "@/components/pdf-html/AssocLevyNoticePdfTemplate";
import { useCompanyPdfContext } from "@/components/pdf-html/useCompanyPdfContext";
import { LEVY_API, levyKeys } from "../../_levy/levy-api";
import { DownloadAssocLevyNoticePdfButton } from "./DownloadAssocLevyNoticePdfButton";

export function LevyNoticeDialog({
  associationId,
  levyId,
  onClose,
}: {
  associationId: string;
  levyId: string | null;
  onClose: () => void;
}) {
  const { context } = useCompanyPdfContext();
  const notice = useQuery({
    queryKey: levyKeys.notice(associationId, levyId ?? ""),
    enabled: !!levyId,
    queryFn: async () => {
      const res = await apiFetch<LevyNoticePrintable>(LEVY_API.notice(associationId, levyId as string));
      if (!res.success || !res.data) throw new Error(formatApiError(res.error) || "Could not load the notice");
      return res.data;
    },
  });
  const data = notice.data;

  return (
    <>
      <Dialog open={!!levyId} onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-[920px]">
          <DialogHeader>
            <DialogTitle>{data ? data.title : "Levy notice"}</DialogTitle>
            <DialogDescription>Print-ready levy notice</DialogDescription>
          </DialogHeader>
          {notice.isLoading ? (
            <Skeleton className="h-96 w-full" />
          ) : notice.error ? (
            <div className="flex items-center gap-2 px-5 py-10 text-sm text-red-700">
              <AlertTriangle className="h-4 w-4" />
              {(notice.error as Error).message}
            </div>
          ) : data ? (
            <>
              <div className="flex flex-wrap gap-2">
                <DownloadAssocLevyNoticePdfButton notice={data} />
                <Button variant="outline" size="sm" onClick={() => window.print()}>
                  <Printer className="mr-1.5 h-4 w-4" />
                  Print
                </Button>
              </div>
              <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                <AssocLevyNoticePdfTemplate notice={data} context={context} />
              </div>
            </>
          ) : (
            <Loader2 className="h-4 w-4 animate-spin" />
          )}
        </DialogContent>
      </Dialog>
      {levyId && data && (
        <PrintRoot>
          <AssocLevyNoticePdfTemplate notice={data} context={context} />
        </PrintRoot>
      )}
    </>
  );
}
