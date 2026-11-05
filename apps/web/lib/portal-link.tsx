"use client";

import NextLink from "next/link";
import type { ComponentProps } from "react";
import { rewriteAdminHref, usePortal } from "./portal";

export default function Link(props: ComponentProps<typeof NextLink>) {
  const { basePath } = usePortal();
  const href =
    typeof props.href === "string"
      ? rewriteAdminHref(props.href, basePath)
      : props.href;
  return <NextLink {...props} href={href} />;
}
