"use client";

import { useRouter as useNextRouter } from "next/navigation";
import { rewriteAdminHref, usePortal } from "./portal";

export function useRouter() {
  const router = useNextRouter();
  const { basePath } = usePortal();

  return {
    ...router,
    push: (href: string, opts?: Parameters<typeof router.push>[1]) =>
      router.push(rewriteAdminHref(href, basePath), opts),
    replace: (href: string, opts?: Parameters<typeof router.replace>[1]) =>
      router.replace(rewriteAdminHref(href, basePath), opts),
  };
}
