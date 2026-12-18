// Each team's place in its division, e.g. "2nd", for the line under its record.
import type { Standings } from "./types";

export const ordinal = (n: number) => {
  const tens = n % 100;
  return `${n}${tens >= 11 && tens <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

// No Object.fromEntries: the Car Thing's Chromium 69 doesn't have it (added in 73).
export const placesOf = (s?: Standings): Record<string, string> => {
  const out: Record<string, string> = {};
  for (const d of s?.divisions ?? []) {
    // College: a place in the conference only once conference games have been played; before,
    // ESPN orders them by their whole record.
    if (!d.conference && !d.rows.some((r) => /^[1-9]|-[1-9]/.test(r.conf))) continue;
    d.rows.forEach((r, i) => (out[r.abbr] = ordinal(i + 1)));
  }
  return out;
};
