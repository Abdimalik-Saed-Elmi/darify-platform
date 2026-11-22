"use client";

/**
 * THE OFFER A RESERVATION LINK OPENS (the owner, 18 November 2026, 15:25 section 1).
 *
 * Follows: app/auth/invitation/[token]/page.tsx - the project's other public token page: the check
 * on load, the three states (checking, unusable, loaded), the same shell, card and alert.
 *
 * Staff send a link to a named person by SMS or WhatsApp. The person opens it, sees the Unit and
 * the terms that were quoted, and that is all. THE PAGE READS AND SHOWS: there is no payment on it,
 * no form, no input and no button, because there is nothing here to write. The reservation is made
 * by staff recording the deposit, exactly as before.
 *
 * WHOSE PAGE IT IS. The client Company's: its name and its logo, never ours (his section 9). The
 * shell is told so (`client`), which takes our panel, our logo and our footer off it.
 *
 * WHAT A STRANGER IS TOLD. A link that was never real, one that has expired, one that was used and
 * one that was withdrawn are ONE answer from the API (404, one code, one sentence) and ONE sentence
 * here, the same one every time. Nothing on this page may tell them apart, and it does not read the
 * API's wording to decide what to say.
 */

import { use, useEffect, useState } from "react";
import { format } from "date-fns";
import { Loader2 } from "lucide-react";
import { apiFetch } from "@/lib/api-client";
import { minorToMajor } from "@/lib/association-statements";
import { formatUnitDisplay } from "@/lib/format-unit-label";
import { formatMoney } from "@/lib/money";
import { formatOwnerInvoiceDate } from "@/lib/owner-invoices";
import { AuthCard, AuthShell } from "@/app/auth/sign-in/_components/AuthShell";
import { AuthAlert } from "@/app/auth/sign-in/_components/auth-ui";

/** GET /api/v1/auth/reservation-link/:token, as reservation-link.service.ts::ReservationLinkPage answers it. */
type ReservationLinkOffer = {
  company: { name: string; logo: string | null };
  firstName: string | null;
  unit: {
    unitNumber: string;
    unitType: string | null;
    floorNumber: number | null;
    rooms: number | null;
    bathrooms: number | null;
    sizeSqm: number | null;
    imageUrl: string | null;
    buildingName: string | null;
    city: string | null;
  };
  /** The two dates are calendar days ("YYYY-MM-DD"); the deposit is integer minor units. */
  terms: { holdFrom: string; holdUntil: string; depositMinor: number; currency: string };
  /** An instant: the moment the link stops opening. */
  expiresAt: string;
};

/** The API's one code for every link that cannot be opened. */
const NOT_VALID_CODE = "RESERVATION_LINK_NOT_VALID";

/** The one sentence, word for word the API's own, for every reason a link is no good. */
const NOT_VALID = "This link is no longer valid. Ask whoever sent it to you for a new one.";

/** Not a dead link: the answer did not arrive (no signal, too many tries, a fault). The link may still be good. */
const NOT_CHECKED = "This link could not be checked just now. Try again in a few minutes.";

type Loaded = { state: "checking" } | { state: "not-valid" } | { state: "not-checked" } | { state: "offer"; offer: ReservationLinkOffer };

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-[color:var(--ink-3)]">{label}</dt>
      <dd className="mt-0.5 break-words text-sm font-medium text-[color:var(--ink)]">{value}</dd>
    </div>
  );
}

function Offer({ offer }: { offer: ReservationLinkOffer }) {
  const { unit, terms } = offer;
  const [photoFailed, setPhotoFailed] = useState(false);
  const photo = unit.imageUrl && !photoFailed ? unit.imageUrl : null;
  const where = [unit.buildingName, unit.city].filter(Boolean).join(", ");
  const expires = new Date(offer.expiresAt);

  // Only what the Unit actually has: an empty fact is left off, never shown as a dash.
  const facts: { label: string; value: string }[] = [];
  if (unit.unitType) facts.push({ label: "Type", value: unit.unitType });
  if (unit.floorNumber != null) facts.push({ label: "Floor", value: String(unit.floorNumber) });
  if (unit.rooms != null) facts.push({ label: "Rooms", value: String(unit.rooms) });
  if (unit.bathrooms != null) facts.push({ label: "Bathrooms", value: String(unit.bathrooms) });
  if (unit.sizeSqm != null) facts.push({ label: "Size", value: `${unit.sizeSqm} m²` });

  return (
    <div className="space-y-5">
      {photo ? (
        // The photograph is the client's own upload, on a host next/image is not told about.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={photo}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setPhotoFailed(true)}
          className="aspect-video w-full rounded-lg border border-[color:var(--line)] object-cover"
        />
      ) : null}

      <section aria-labelledby="offer-unit">
        <h2 id="offer-unit" className="text-base font-semibold text-[color:var(--ink)]">
          {formatUnitDisplay(unit.unitNumber)}
        </h2>
        {where ? <p className="mt-0.5 text-sm text-[color:var(--ink-2)]">{where}</p> : null}
        {facts.length > 0 ? (
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
            {facts.map((f) => (
              <Fact key={f.label} label={f.label} value={f.value} />
            ))}
          </dl>
        ) : null}
      </section>

      <section aria-labelledby="offer-terms" className="rounded-lg border border-[color:var(--line)] bg-[var(--brand-tint)] px-4 py-4">
        <h2 id="offer-terms" className="text-xs font-semibold uppercase tracking-wider text-[color:var(--ink-2)]">
          The terms
        </h2>
        <dl className="mt-3 space-y-3">
          <div>
            <dt className="text-xs text-[color:var(--ink-2)]">Holding deposit</dt>
            <dd className="mt-0.5 break-words text-xl font-semibold tabular-nums text-[color:var(--ink)]">
              {formatMoney(minorToMajor(terms.depositMinor), terms.currency)}
            </dd>
          </div>
          <div className="grid grid-cols-2 gap-x-4 border-t border-[color:var(--line)] pt-3">
            <div className="min-w-0">
              <dt className="text-xs text-[color:var(--ink-2)]">Move-in date</dt>
              <dd className="mt-0.5 text-sm font-medium text-[color:var(--ink)]">{formatOwnerInvoiceDate(terms.holdFrom)}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-xs text-[color:var(--ink-2)]">Hold until</dt>
              <dd className="mt-0.5 text-sm font-medium text-[color:var(--ink)]">{formatOwnerInvoiceDate(terms.holdUntil)}</dd>
            </div>
          </div>
        </dl>
      </section>

      {/*
        HIS SENTENCE, WORD FOR WORD (the owner, 18 November 2026, 20:15 section 2.2: "A page that cannot
        tell its holder the truth should at least not let him assume the opposite"). One sentence, and
        no second one. It says nothing about this Unit that the page did not already show.
      */}
      <p className="text-sm leading-relaxed text-[color:var(--ink-2)]">
        This is an offer, not a reservation; the unit may be taken until your deposit is recorded.
      </p>

      {Number.isNaN(expires.getTime()) ? null : (
        <p className="text-xs leading-relaxed text-[color:var(--ink-3)]">
          This link can be opened until {format(expires, "dd MMM yyyy")} at {format(expires, "HH:mm")}.
        </p>
      )}
    </div>
  );
}

export default function ReservationLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const [loaded, setLoaded] = useState<Loaded>({ state: "checking" });

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await apiFetch<ReservationLinkOffer>(`/api/v1/auth/reservation-link/${encodeURIComponent(token)}`);
      if (!alive) return;
      if (res.success && res.data) setLoaded({ state: "offer", offer: res.data });
      // Every link that cannot be opened is this one answer. Which of the four reasons it was is not
      // in the response, and nothing here goes looking for it.
      else if (res.status === 404 || res.code === NOT_VALID_CODE) setLoaded({ state: "not-valid" });
      else setLoaded({ state: "not-checked" });
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  const offer = loaded.state === "offer" ? loaded.offer : null;

  return (
    <AuthShell client={offer ? offer.company : null}>
      <AuthCard
        title={
          offer
            ? offer.firstName
              ? `${offer.firstName}, here is your offer`
              : "Here is your offer"
            : loaded.state === "not-valid"
              ? "This link cannot be used"
              : loaded.state === "not-checked"
                ? "This link could not be checked"
                : "Your offer"
        }
        subtitle={
          offer
            ? `From ${offer.company.name}. The unit and the terms you were quoted.`
            : loaded.state === "checking"
              ? "Checking your link."
              : undefined
        }
      >
        {loaded.state === "checking" ? (
          <div className="flex items-center gap-3 text-[color:var(--ink-2)]">
            <Loader2 className="size-5 animate-spin" />
            <p className="text-sm">Checking your link…</p>
          </div>
        ) : loaded.state === "not-valid" ? (
          <AuthAlert variant="warning" className="mb-0">
            {NOT_VALID}
          </AuthAlert>
        ) : loaded.state === "not-checked" ? (
          <AuthAlert variant="info" className="mb-0">
            {NOT_CHECKED}
          </AuthAlert>
        ) : (
          <Offer offer={loaded.offer} />
        )}
      </AuthCard>
    </AuthShell>
  );
}
