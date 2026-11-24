'use client'

import { ProductForm } from '../_components/ProductForm'

export default function NewProductPage() {
  return (
    <main className="min-h-screen bg-slate-50/60 [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans [&_h4]:font-sans px-0 py-1 md:px-2 md:py-2">
      <div className="mx-auto max-w-3xl">
        <ProductForm />
      </div>
    </main>
  )
}
