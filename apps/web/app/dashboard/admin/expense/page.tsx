'use client'

import { ExpenseHub } from './_components/List'

export default function ExpenseManagementPage() {
  return (
    <main
      className="min-h-screen p-4 md:p-8"
      style={{
        background:
          'radial-gradient(ellipse 120% 80% at 10% 0%, #ede9fe 0%, #faf5ff 22%, #fffbeb 55%, #f8fafc 100%)',
      }}
    >
      <div className="mx-auto max-w-7xl">
        <ExpenseHub />
      </div>
    </main>
  )
}
