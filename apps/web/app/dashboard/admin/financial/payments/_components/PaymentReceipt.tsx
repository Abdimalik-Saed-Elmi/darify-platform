"use client";

import { useCompanyBranding } from "@/hooks/useCompanyBranding";
import type { FinancialPaymentDetail } from "../../_components/types";
import { formatMoney } from "../../_components/types";
import { decodeHtmlEntities } from "@/lib/decode-html-entities";

type Props = {
  payment: FinancialPaymentDetail;
};

function formatDiscount(
  type?: FinancialPaymentDetail["discountType"],
  value?: number | null,
): string | null {
  if (!type || type === "NONE" || value == null) return null;
  if (type === "PERCENTAGE") return `${value}%`;
  return formatMoney(value);
}

export function PaymentReceipt({ payment }: Props) {
  const { companyName, logoUrl } = useCompanyBranding();
  const receivedDate = new Date(payment.paidAt).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const discountLabel = formatDiscount(
    payment.discountType,
    payment.discountValue,
  );

  return (
    <div
      id="payment-receipt"
      className="mx-auto w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm print:max-w-none print:rounded-none print:border-0 print:shadow-none"
    >
      <div className="h-1 bg-linear-to-r from-emerald-500 via-teal-500 to-cyan-500" />

      <div className="border-b border-slate-100 px-6 py-6 text-center">
        {logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={logoUrl}
            src={logoUrl}
            alt={companyName}
            className="mx-auto mb-3 h-10 max-h-10 w-auto max-w-[120px] object-contain print:h-10 print:max-h-10 print:max-w-[120px]"
          />
        ) : (
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-linear-to-br from-emerald-50 to-teal-50 ring-1 ring-emerald-100">
            <span className="text-lg font-bold text-emerald-700">
              {companyName.charAt(0)}
            </span>
          </div>
        )}
        <h2 className="text-lg font-bold tracking-tight text-slate-900">
          {companyName}
        </h2>
        <p className="mt-1 text-xs font-semibold uppercase tracking-widest text-emerald-600">
          Payment Receipt
        </p>
      </div>

      <div className="space-y-4 px-6 py-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Receipt #
            </p>
            <p className="font-mono text-sm font-bold text-slate-900">
              {payment.receiptNumber}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Date
            </p>
            <p className="text-sm font-semibold text-slate-900">{receivedDate}</p>
          </div>
        </div>

        <div className="rounded-xl bg-linear-to-br from-emerald-50 to-teal-50 px-4 py-4 text-center ring-1 ring-emerald-100">
          <p className="text-xs font-medium uppercase tracking-wide text-emerald-700">
            Amount Received
          </p>
          <p className="mt-1 text-3xl font-bold tabular-nums text-emerald-800">
            {formatMoney(payment.amount)}
          </p>
          {payment.status === "PARTIAL" && (
            <p className="mt-1 text-xs font-medium text-amber-700">
              Partial payment
            </p>
          )}
        </div>

        <dl className="divide-y divide-slate-100 text-sm">
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-slate-500">Tenant</dt>
            <dd className="text-right font-medium text-slate-900">
              {payment.tenant.displayName || "—"}
            </dd>
          </div>
          {payment.unit && (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Property</dt>
              <dd className="text-right font-medium text-slate-900">
                {payment.unit.building.name} · {payment.unit.unitNumber}
              </dd>
            </div>
          )}
          {payment.invoice && (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Invoice</dt>
              <dd className="text-right font-medium text-slate-900">
                {payment.invoice.invoiceNumber}
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-slate-500">Payment method</dt>
            <dd className="text-right font-medium text-slate-900">
              {payment.paymentMethod.name}
            </dd>
          </div>
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-slate-500">Received to</dt>
            <dd className="text-right font-medium text-slate-900">
              {payment.account.name}
            </dd>
          </div>
          {payment.ownerAccount && (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Owner account</dt>
              <dd className="text-right font-medium text-slate-900">
                {payment.ownerAccount.owner.name}
                <span className="mt-0.5 block text-xs font-normal text-slate-500">
                  Net {formatMoney(payment.ownerAccount.netAmount)} after fees
                </span>
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-4 py-2.5">
            <dt className="text-slate-500">Payment month</dt>
            <dd className="text-right font-medium text-slate-900">
              {decodeHtmlEntities(payment.paymentMonth)}
            </dd>
          </div>
          {payment.paymentPeriod && (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Period</dt>
              <dd className="text-right font-medium text-slate-900">
                {decodeHtmlEntities(payment.paymentPeriod)}
              </dd>
            </div>
          )}
          {payment.billedAmount != null && (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Billed amount</dt>
              <dd className="text-right font-medium text-slate-900">
                {formatMoney(payment.billedAmount)}
              </dd>
            </div>
          )}
          {discountLabel && (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Discount</dt>
              <dd className="text-right font-medium text-slate-900">
                {discountLabel}
              </dd>
            </div>
          )}
          {payment.recordedBy && (
            <div className="flex justify-between gap-4 py-2.5">
              <dt className="text-slate-500">Received by</dt>
              <dd className="text-right font-medium text-slate-900">
                {payment.recordedBy.name}
              </dd>
            </div>
          )}
        </dl>

        {payment.notes && (
          <div className="rounded-lg border border-slate-100 bg-slate-50 px-4 py-3">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Notes
            </p>
            <p className="mt-1 text-sm text-slate-700">{decodeHtmlEntities(payment.notes)}</p>
          </div>
        )}
      </div>

      <div className="border-t border-slate-100 px-6 py-4 text-center">
        <p className="text-xs text-slate-400">
          Thank you for your payment. This receipt confirms funds received.
        </p>
      </div>
    </div>
  );
}
