"use client";

import { COUNTRIES, type Country } from "@/lib/utils/phone";

interface CountryCodeSelectProps {
  value: Country;
  onChange: (country: Country) => void;
  disabled?: boolean;
}

/** Dial-code dropdown paired with a phone number input (AuthTextField's leftSlot). */
export function CountryCodeSelect({ value, onChange, disabled }: CountryCodeSelectProps) {
  return (
    <select
      value={value.iso}
      onChange={(e) => {
        const next = COUNTRIES.find((c) => c.iso === e.target.value);
        if (next) onChange(next);
      }}
      disabled={disabled}
      className="shrink-0 bg-transparent text-sm text-text-primary focus:outline-none"
      aria-label="Country code"
    >
      {COUNTRIES.map((c) => (
        <option key={c.iso} value={c.iso}>
          {c.dialCode} {c.iso}
        </option>
      ))}
    </select>
  );
}
