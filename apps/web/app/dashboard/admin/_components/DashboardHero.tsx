// Follows: app/dashboard/admin/_components/AdminDashboardView.tsx (catalogue row 4)
// The hero band of the admin dashboard. The skyline is markup lifted unchanged from
// docs/ui/dashboard-mockup.html (design spec: drawn, never an image file).
"use client";

import Image from "next/image";
import { Building2 } from "lucide-react";

type Props = {
    companyName: string;
    /**
     * What the band names, when it is not the company. The building manager's dashboard names the
     * buildings they manage: "A manager works for one or two buildings, not the company; the hero
     * should name what they manage" (backlog 12, approved 15 November 2026).
     */
    heading?: string;
    companyLogo?: string | null;
    firstName: string;
    /** The live clock, "HH:MM:SS" as the page formats it today. */
    timeStr: string;
    dateStr: string;
    dateShort: string;
};

/*
 * Skyline colours. The rule: the silhouette must be darker than every point of the sky
 * behind it; the windows are the detail, never the subject. (Before: back row #0B5894,
 * front row #1270B4, sky end #0E66AB, windows #8FC6EE at .62 - the buildings vanished
 * into the sky and only the windows showed.) The hero keeps its own gradient in both
 * themes: it is a picture of a city, not a surface, so no dark-mode rule may reach it.
 *
 * THE PICTURE IS THE COMPANY'S (the owner, 18 November 2026, 21:10: "Company theme - the client's
 * own. Their dashboard hero, their module accents, their chrome."). Every colour here was a
 * literal - the banner, the veil, the sky, the buildings, the windows, the quiet text - so a
 * company that chose maroon and teal kept a navy banner with gold windows under a maroon sidebar.
 * They are --company-hero-* now (app/globals.css). The defaults are the literals that stood here,
 * so the default picture has not moved; a company's own colours re-make each one, the colour
 * itself or darker, which keeps the rule above (the silhouette darker than the sky) and keeps the
 * white text readable. The lit windows are the company's accent, --company-secondary.
 * lib/company-colours.test.ts fails if a colour literal comes back into this file.
 */
function Skyline() {
    return (
        <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 h-full w-[58%] opacity-95"
            viewBox="0 0 520 120"
            fill="none"
            preserveAspectRatio="xMidYMax slice"
        >
            <defs>
                <linearGradient id="dashHeroSky" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" style={{ stopColor: "var(--company-hero-sky-top)" }} />
                    <stop offset="1" style={{ stopColor: "var(--company-hero-sky-bottom)" }} />
                </linearGradient>
            </defs>
            <rect width="520" height="120" fill="url(#dashHeroSky)" />
            <g className="fill-[var(--company-hero-skyline-back)]" fillOpacity=".55">
                <rect x="14" y="52" width="48" height="68" rx="2" />
                <rect x="72" y="34" width="38" height="86" rx="2" />
                <rect x="300" y="44" width="42" height="76" rx="2" />
                <rect x="470" y="60" width="40" height="60" rx="2" />
            </g>
            <g className="fill-[var(--company-hero-skyline-front)]">
                <rect x="120" y="26" width="62" height="94" rx="3" />
                <rect x="192" y="48" width="44" height="72" rx="3" />
                <rect x="246" y="14" width="46" height="106" rx="3" />
                <rect x="352" y="38" width="56" height="82" rx="3" />
                <rect x="418" y="58" width="42" height="62" rx="3" />
            </g>
            <g className="fill-[var(--company-hero-window)]" fillOpacity=".8">
                <rect x="128" y="36" width="7" height="8" rx="1" />
                <rect x="140" y="36" width="7" height="8" rx="1" />
                <rect x="152" y="36" width="7" height="8" rx="1" />
                <rect x="164" y="36" width="7" height="8" rx="1" />
                <rect x="128" y="52" width="7" height="8" rx="1" />
                <rect x="140" y="52" width="7" height="8" rx="1" />
                <rect x="152" y="52" width="7" height="8" rx="1" />
                <rect x="164" y="52" width="7" height="8" rx="1" />
                <rect x="128" y="68" width="7" height="8" rx="1" />
                <rect x="152" y="68" width="7" height="8" rx="1" />
                <rect x="164" y="68" width="7" height="8" rx="1" />
                <rect x="128" y="84" width="7" height="8" rx="1" />
                <rect x="140" y="84" width="7" height="8" rx="1" />
                <rect x="164" y="84" width="7" height="8" rx="1" />
                <rect x="254" y="24" width="7" height="8" rx="1" />
                <rect x="266" y="24" width="7" height="8" rx="1" />
                <rect x="278" y="24" width="7" height="8" rx="1" />
                <rect x="254" y="40" width="7" height="8" rx="1" />
                <rect x="266" y="40" width="7" height="8" rx="1" />
                <rect x="278" y="40" width="7" height="8" rx="1" />
                <rect x="254" y="56" width="7" height="8" rx="1" />
                <rect x="278" y="56" width="7" height="8" rx="1" />
                <rect x="254" y="72" width="7" height="8" rx="1" />
                <rect x="266" y="72" width="7" height="8" rx="1" />
                <rect x="278" y="72" width="7" height="8" rx="1" />
                <rect x="200" y="58" width="7" height="8" rx="1" />
                <rect x="212" y="58" width="7" height="8" rx="1" />
                <rect x="224" y="58" width="7" height="8" rx="1" />
                <rect x="200" y="74" width="7" height="8" rx="1" />
                <rect x="224" y="74" width="7" height="8" rx="1" />
                <rect x="360" y="48" width="7" height="8" rx="1" />
                <rect x="372" y="48" width="7" height="8" rx="1" />
                <rect x="384" y="48" width="7" height="8" rx="1" />
                <rect x="396" y="48" width="7" height="8" rx="1" />
                <rect x="360" y="64" width="7" height="8" rx="1" />
                <rect x="384" y="64" width="7" height="8" rx="1" />
                <rect x="396" y="64" width="7" height="8" rx="1" />
                <rect x="360" y="80" width="7" height="8" rx="1" />
                <rect x="372" y="80" width="7" height="8" rx="1" />
                <rect x="396" y="80" width="7" height="8" rx="1" />
                <rect x="426" y="68" width="7" height="8" rx="1" />
                <rect x="438" y="68" width="7" height="8" rx="1" />
                <rect x="450" y="68" width="7" height="8" rx="1" />
                <rect x="426" y="84" width="7" height="8" rx="1" />
                <rect x="450" y="84" width="7" height="8" rx="1" />
            </g>
            <g className="fill-[var(--company-secondary)]" fillOpacity=".85">
                <rect x="140" y="68" width="7" height="8" rx="1" />
                <rect x="152" y="84" width="7" height="8" rx="1" />
                <rect x="266" y="56" width="7" height="8" rx="1" />
                <rect x="212" y="74" width="7" height="8" rx="1" />
                <rect x="372" y="64" width="7" height="8" rx="1" />
                <rect x="384" y="80" width="7" height="8" rx="1" />
                <rect x="438" y="84" width="7" height="8" rx="1" />
            </g>
        </svg>
    );
}

export function DashboardHero({
    companyName,
    heading,
    companyLogo,
    firstName,
    timeStr,
    dateStr,
    dateShort,
}: Props) {
    // Hours and minutes at 24px, seconds in their own smaller span (design spec, "The clock").
    const parts = timeStr.split(":");
    const hoursMinutes = parts.length === 3 ? parts.slice(0, 2).join(":") : timeStr;
    const seconds = parts.length === 3 ? `:${parts[2]}` : "";

    return (
        <section className="relative flex min-h-[92px] items-center overflow-hidden rounded-[10px] bg-[linear-gradient(100deg,var(--company-hero-from)_0%,var(--company-hero-mid)_48%,var(--company-hero-to)_100%)] px-5 py-4">
            <Skyline />
            {/* The veil is a gradient, not an opacity, so text contrast does not depend on the crop. */}
            <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,var(--company-hero-from)_0%,color-mix(in_srgb,var(--company-hero-veil-near)_96%,transparent)_38%,color-mix(in_srgb,var(--company-hero-veil-far)_35%,transparent)_72%,transparent_100%)]" />
            <div className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-[var(--company-secondary)]" />

            <div className="relative z-[2] flex w-full items-center gap-3.5">
                {companyLogo ? (
                    <div className="relative h-10 w-10 shrink-0 overflow-hidden rounded-[10px] border border-white/20 bg-white/15">
                        <Image
                            key={companyLogo}
                            src={companyLogo}
                            alt={companyName}
                            fill
                            className="object-cover"
                            sizes="40px"
                            unoptimized
                        />
                    </div>
                ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-white/20 bg-white/15 text-white">
                        <Building2 className="h-5 w-5" />
                    </div>
                )}
                <div className="min-w-0">
                    <h1 className="truncate text-[19px] leading-tight font-bold tracking-tight text-white">
                        {heading || companyName}
                    </h1>
                    <p className="mt-px text-xs text-[color:var(--company-hero-welcome)]">
                        Welcome back, <span className="font-semibold text-white">{firstName}</span>
                    </p>
                </div>
                <div className="ml-auto shrink-0 text-right">
                    <p className="text-2xl leading-[1.1] font-[650] tracking-tight text-white tabular-nums">
                        {hoursMinutes}
                        {seconds ? (
                            <span className="ml-px text-sm font-medium text-[color:var(--company-hero-seconds)]">{seconds}</span>
                        ) : null}
                    </p>
                    <p className="mt-0.5 hidden text-[11px] text-[color:var(--company-hero-date)] sm:block">{dateStr}</p>
                    <p className="mt-0.5 text-[11px] text-[color:var(--company-hero-date)] sm:hidden">{dateShort}</p>
                </div>
            </div>
        </section>
    );
}
