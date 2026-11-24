"use client";

import type { ReactNode } from "react";

type Props = {
  children: ReactNode;
};

export function UtilityPageShell({ children }: Props) {
  return (
    <main className="min-h-screen bg-slate-50/50 p-4 md:p-6 lg:p-8">
      <div className="mx-auto max-w-7xl">{children}</div>
    </main>
  );
}
