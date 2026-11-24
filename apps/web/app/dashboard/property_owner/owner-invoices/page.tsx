"use client";

import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { OWNER_PORTAL_API } from "@/lib/owner-invoices";
import { OwnerInvoicesTable } from "@/app/dashboard/admin/financial/owner-invoices/_components/OwnerInvoicesTable";
import { OwnerInvoicePaymentsTable } from "@/app/dashboard/admin/financial/owner-invoices/_components/OwnerInvoicePaymentsTable";

const detailHref = (id: string) => `/dashboard/property_owner/owner-invoices/${id}`;

/** Owner portal: the Owner's own Owner Invoices and payments, read-only. */
export default function PropertyOwnerInvoicesPage() {
  const [tab, setTab] = useState("invoices");
  return (
    <main className="min-h-screen bg-slate-50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Owner invoices</h1>
          <p className="mt-1 text-sm text-slate-500">
            Monthly owner service charge for your units, and the payments made against it.
          </p>
        </div>
        <Tabs value={tab} onValueChange={setTab} className="gap-4">
          <TabsList className="h-10 w-max border border-slate-200 bg-white shadow-sm">
            <TabsTrigger value="invoices" className="px-3">Invoices</TabsTrigger>
            <TabsTrigger value="payments" className="px-3">Payments</TabsTrigger>
          </TabsList>
          <TabsContent value="invoices">
            <OwnerInvoicesTable
              filters={{}}
              hideOwner
              endpoint={OWNER_PORTAL_API.invoices}
              detailHref={detailHref}
              emptyText="You have no owner invoices yet"
              readOnly
            />
          </TabsContent>
          <TabsContent value="payments">
            <OwnerInvoicePaymentsTable
              hideOwner
              endpoint={OWNER_PORTAL_API.payments}
              invoiceHref={detailHref}
              pdfContextEndpoint={OWNER_PORTAL_API.pdfContext}
              readOnly
            />
          </TabsContent>
        </Tabs>
      </div>
    </main>
  );
}
