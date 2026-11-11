"use client";

// New file (Brief 14 C, R10-C1). Follows: components/ui/searchable-select.tsx (the country list is long) and the
// Input and Label pairing of app/dashboard/admin/buildings/_components/BuildingFormWizard.tsx (Country select, Manager Phone).
// The shared country and phone field. It stores what the forms store today: the country as its English name (C2, no
// "Other") and the phone as free text, now in the full international form (C4). Not yet wired into any form.

import { SearchableSelect } from "@/components/ui/searchable-select";
import { Input } from "@/components/ui/input";
import { COUNTRIES, DEFAULT_COUNTRY_NAME, dialCodeFor } from "@/lib/countries";
import { normalizePhone, phoneAfterCountryChange } from "@/lib/country-phone";

const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.name, label: `${c.name} (+${c.dial})`, keywords: `${c.iso} ${c.dial}` }));

export function CountrySelect({
  id,
  value,
  onChange,
  disabled,
  className,
}: {
  id?: string;
  /** The stored English name. Empty shows the default, Somalia, through the caller's initial state. */
  value: string;
  onChange: (country: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <SearchableSelect
      id={id}
      value={value}
      onValueChange={onChange}
      options={COUNTRY_OPTIONS}
      placeholder="Select Country"
      searchPlaceholder="Search country or code..."
      emptyText="No country found."
      disabled={disabled}
      className={className}
    />
  );
}

/**
 * Country and phone together. Choosing a country fills its dial code into an empty phone (Somalia fills +252). The
 * number is tidied into the international form when the field is left.
 */
export function CountryPhoneField({
  country,
  phone,
  onChange,
  countryId = "country",
  phoneId = "phone",
  phonePlaceholder = "Enter phone",
  disabled,
  inputClassName,
}: {
  country: string;
  phone: string;
  onChange: (next: { country: string; phone: string }) => void;
  countryId?: string;
  phoneId?: string;
  phonePlaceholder?: string;
  disabled?: boolean;
  inputClassName?: string;
}) {
  const current = country || DEFAULT_COUNTRY_NAME;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <CountrySelect
        id={countryId}
        value={current}
        disabled={disabled}
        onChange={(next) => onChange({ country: next, phone: phoneAfterCountryChange(phone, current, next) })}
        className={inputClassName}
      />
      <Input
        id={phoneId}
        type="tel"
        inputMode="tel"
        value={phone}
        disabled={disabled}
        placeholder={phonePlaceholder}
        onChange={(e) => onChange({ country: current, phone: e.target.value })}
        onFocus={() => {
          if (phone.trim() === "") onChange({ country: current, phone: dialCodeFor(current) });
        }}
        onBlur={(e) => {
          const tidy = normalizePhone(e.target.value, current);
          if (tidy !== e.target.value) onChange({ country: current, phone: tidy });
        }}
        className={inputClassName}
      />
    </div>
  );
}
