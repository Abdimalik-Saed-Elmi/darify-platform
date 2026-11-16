"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAssociationUse, useSalesUse, type ModuleKey } from "./module-access-api";

/**
 * OFF MEANS GONE, INCLUDING FOR SOMEONE WHO TYPES THE URL (the owner, PLATFORM.md section 4).
 *
 * The sidebar stopped showing a switched-off business line, and the API has always refused its
 * routes - but a typed or bookmarked URL would still render the screen's frame around an error. A
 * person who cannot have the module should not be looking at its page at all, so this sends them to
 * their own dashboard **with nothing said**.
 *
 * That last part is a decision I took rather than asked (his standing rule of 01:10): the other
 * answer was a 404 page, and a 404 tells you something is there - which is the opposite of gone.
 *
 * It guards on BOTH levels, which is his ruling of 05:10: the company's entitlement and this user's
 * own grant. "A locked door is a locked door at every level, and a person who cannot use a screen is
 * not helped by being shown where it would have been."
 *
 * Nothing is redirected while the answer is unknown (`isLoading`): a guard that fires on a slow
 * network throws people off their own screens.
 */
export function ModuleGuard({ capability, children }: { capability: ModuleKey; children: React.ReactNode }) {
  const router = useRouter();
  const assoc = useAssociationUse();
  const sales = useSalesUse();
  const { use, isLoading } = capability === "assoc" ? assoc : sales;
  const off = !isLoading && use === "none";

  useEffect(() => {
    if (off) router.replace("/dashboard/admin");
  }, [off, router]);

  if (off) return null;
  return <>{children}</>;
}
