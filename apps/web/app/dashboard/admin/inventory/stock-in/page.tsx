'use client'

import { InventoryStockInForm } from '../_components/InventoryStockInForm'

export default function InventoryStockInPage() {
  return (
    <main className="min-h-screen bg-slate-50/60 [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans [&_h4]:font-sans px-4 py-5 md:px-6 md:py-6 lg:px-8">
      <div className="mx-auto max-w-3xl">
        <InventoryStockInForm />
      </div>
    </main>
  )
}
