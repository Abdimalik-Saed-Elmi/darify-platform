"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BillPdfTemplate } from "@/components/pdf-html/BillPdfTemplate";
import {
  generatePdfBlobFromElement,
  PDF_OFFSCREEN_MOUNT_STYLE,
  safePdfFilename,
} from "@/components/pdf-html/generatePdf";
import { useUtilityPdfContext } from "@/components/pdf-html/useUtilityPdfContext";
import { apiFetch } from "@/lib/api-client";
import { formatApiError } from "@/lib/format-api-error";
import type { UtilityBill } from "../types";

type ReminderChannel = "sms" | "whatsapp" | "email";

type SendContext = {
  bill: { billNumber: string; status: string };
  tenant: { contactPhone: string | null; contactEmail: string | null };
  channels: {
    sms: { configured: boolean };
    whatsapp: { configured: boolean };
    email: { configured: boolean };
  };
  templates: {
    sms: string;
    whatsapp: string;
    emailSubject: string;
    emailBody: string;
  };
};

type Props = {
  bill: UtilityBill;
};

function pickConfiguredChannels(ctx: SendContext): ReminderChannel[] {
  const channels: ReminderChannel[] = [];
  if (ctx.channels.sms.configured) channels.push("sms");
  if (ctx.channels.whatsapp.configured) channels.push("whatsapp");
  if (ctx.channels.email.configured) channels.push("email");
  return channels;
}

/**
 * Silently delivers a newly saved bill via configured channels with PDF, then clears `?deliver=1`.
 *
 * NOTHING IN THIS APPLICATION SETS THAT FLAG (verified 17 November 2026: this file is the only one in
 * the whole web app that mentions `deliver`). So this component is unreachable, and the "Save & send"
 * button that was supposed to reach it has been renamed to "Save" rather than left lying about what it
 * does - the owner's ruling of 01:20, "make it true or take the words off the button".
 *
 * It is kept rather than deleted because it is the mechanism, and the mechanism is wanted: the way to
 * make the button true again is to navigate here with `?deliver=1` after a save. Whoever does that
 * owes the button its words back, and a test that a bill actually reaches a tenant.
 */
export function BillAutoDeliver({ bill }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryClient = useQueryClient();
  const shouldDeliver = searchParams.get("deliver") === "1";
  const { context: pdfContext, isLoading: pdfContextLoading } =
    useUtilityPdfContext();
  const pdfTemplateRef = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);

  const { data: sendContext } = useQuery({
    queryKey: ["utility-bill-send-context", bill.id, "auto-deliver"],
    queryFn: async () => {
      const res = await apiFetch<SendContext>(
        `/api/v1/utility/bills/${bill.id}/send-context`,
      );
      if (!res.success) throw new Error(formatApiError(res.error));
      return res.data!;
    },
    enabled: shouldDeliver && !started,
  });

  useEffect(() => {
    if (!shouldDeliver || started || !sendContext || pdfContextLoading || !pdfContext) {
      return;
    }

    const channels = pickConfiguredChannels(sendContext);
    if (!channels.length) {
      const params = new URLSearchParams(searchParams.toString());
      params.delete("deliver");
      const next = params.toString();
      router.replace(
        next
          ? `/dashboard/utility/bills/${bill.id}?${next}`
          : `/dashboard/utility/bills/${bill.id}`,
        { scroll: false },
      );
      return;
    }

    let cancelled = false;
    setStarted(true);

    void (async () => {
      try {
        await new Promise((r) => setTimeout(r, 150));
        if (cancelled || !pdfTemplateRef.current) return;

        const body: Record<string, unknown> = {
          channels,
          attachPdf: true,
          messages: {
            sms: sendContext.templates.sms,
            whatsapp: sendContext.templates.whatsapp,
            emailSubject: sendContext.templates.emailSubject,
            emailBody: sendContext.templates.emailBody,
          },
        };

        const needsPdf = channels.some((ch) => ch === "email" || ch === "whatsapp");
        if (needsPdf) {
          const { base64 } = await generatePdfBlobFromElement(pdfTemplateRef.current);
          body.pdf = {
            base64,
            filename: safePdfFilename(sendContext.bill.billNumber, "Bill"),
          };
        }

        if (sendContext.tenant.contactPhone) {
          body.toPhone = sendContext.tenant.contactPhone;
        }
        if (sendContext.tenant.contactEmail) {
          body.toEmail = sendContext.tenant.contactEmail;
        }

        await apiFetch(`/api/v1/utility/bills/${bill.id}/send`, {
          method: "POST",
          body: JSON.stringify(body),
        });

        await queryClient.invalidateQueries({ queryKey: ["utility-bill", bill.id] });
      } catch {
        // Channel delivery (SMS/email/WhatsApp) is best-effort; the bill is already saved.
      } finally {
        if (cancelled) return;
        const params = new URLSearchParams(searchParams.toString());
        params.delete("deliver");
        const next = params.toString();
        router.replace(
          next
            ? `/dashboard/utility/bills/${bill.id}?${next}`
            : `/dashboard/utility/bills/${bill.id}`,
          { scroll: false },
        );
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    bill.id,
    pdfContext,
    pdfContextLoading,
    queryClient,
    router,
    searchParams,
    sendContext,
    shouldDeliver,
    started,
  ]);

  if (!shouldDeliver) return null;

  return (
    <div aria-hidden style={PDF_OFFSCREEN_MOUNT_STYLE}>
      <BillPdfTemplate ref={pdfTemplateRef} bill={bill} context={pdfContext} />
    </div>
  );
}
