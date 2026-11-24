"use client";

import { BulkRecordPayment } from "./_components/BulkRecordPayment";

export default function BulkRecordPaymentPage() {
  return (
    <main
      className="min-h-screen p-4 md:p-6 lg:p-8"
      style={{
        background:
          "radial-gradient(ellipse 120% 80% at 10% 0%, #d1fae5 0%, #ecfdf5 22%, #f8fafc 55%, #f1f5f9 100%)",
      }}
    >
      <div className="mx-auto max-w-7xl">
        <BulkRecordPayment />
      </div>
    </main>
  );
}
