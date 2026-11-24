"use client";

import { User, UserRound } from "lucide-react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { withImageCacheBust } from "@/lib/image-cache-bust";
import { cn } from "@/lib/utils";

import { usableTenantListPhotoUrl } from "./tenant-identity";

type TenantGender = "male" | "female" | "neutral";

function normalizeGender(gender?: string | null): TenantGender {
  const g = (gender ?? "").trim().toLowerCase();
  if (g === "male" || g === "m") return "male";
  if (g === "female" || g === "f") return "female";
  return "neutral";
}

function GenderSilhouette({ gender }: { gender: TenantGender }) {
  if (gender === "female") {
    return <UserRound className="h-4 w-4" strokeWidth={1.75} aria-hidden />;
  }
  if (gender === "male") {
    return <User className="h-4 w-4" strokeWidth={1.75} aria-hidden />;
  }
  return <User className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden />;
}

const FALLBACK_TONE: Record<TenantGender, string> = {
  male: "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200/90",
  female: "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-600/15",
  neutral: "bg-slate-50 text-slate-400 ring-1 ring-inset ring-slate-200/80",
};

export function TenantListAvatar({
  tenantId,
  photoUrl,
  gender,
  name,
  updatedAt,
  className,
}: {
  tenantId: string;
  photoUrl?: string | null;
  gender?: string | null;
  name: string;
  updatedAt?: string | null;
  className?: string;
}) {
  const src = usableTenantListPhotoUrl(photoUrl, tenantId);
  const busted = src ? withImageCacheBust(src, updatedAt) : "";
  const tone = normalizeGender(gender);

  return (
    <Avatar
      className={cn(
        "mt-0.5 size-8 shrink-0 shadow-sm ring-1 ring-slate-200/80",
        className,
      )}
    >
      {busted ? (
        <AvatarImage
          src={busted}
          alt={name}
          className="object-cover"
          referrerPolicy="no-referrer"
        />
      ) : null}
      <AvatarFallback
        className={cn("rounded-full", FALLBACK_TONE[tone])}
        delayMs={busted ? 80 : 0}
      >
        <span className="sr-only">{name}</span>
        <GenderSilhouette gender={tone} />
      </AvatarFallback>
    </Avatar>
  );
}
