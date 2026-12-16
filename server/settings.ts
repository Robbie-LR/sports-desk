// The settings shown in the DeskThing app on the PC. DeskThing draws the form, keeps the
// values, and reports every change.
import { DeskThing } from "@deskthing/server";
import { SETTING_TYPES, type AppSettings } from "@deskthing/types";
import type { ScrollSpeed } from "../shared/types";
import { ALL, ALL_NAME } from "./all";
import { LEAGUES } from "./leagues";

export type Settings = { firstLeague: string; scroll: ScrollSpeed };

// DeskThing only takes over a setting it already has if the version changed, for example
// because a league was added.
const FORM = {
  firstLeague: {
    id: "firstLeague",
    version: [ALL, ...LEAGUES.map((l) => l.key)].join("+"),
    type: SETTING_TYPES.SELECT,
    label: "What to open first",
    description: "What you see when you open Sports Desk on the Car Thing: one league, or your teams from all of them.",
    value: LEAGUES[0].key,
    options: [{ label: ALL_NAME, value: ALL }, ...LEAGUES.map((l) => ({ label: l.name, value: l.key }))],
  },
  scroll: {
    id: "scroll",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "Scroll speed",
    description: "How far the dial moves in lists, such as scores, league leaders and the team picker.",
    value: "normal",
    options: [
      { label: "Slow: two clicks for each row", value: "slow" },
      { label: "Normal: one row for each click", value: "normal" },
      { label: "Fast: two rows for each click when you turn quickly", value: "fast" },
      { label: "Very fast: four rows for each click when you turn quickly", value: "faster" },
    ],
  },
};

// The values in what DeskThing saved or reported, with the defaults for anything missing.
export function readSettings(saved: any): Settings {
  const value = (key: keyof Settings) => {
    const v = saved?.[key]?.value;
    return FORM[key].options.some((o) => o.value === v) ? v : FORM[key].value;
  };
  return { firstLeague: value("firstLeague"), scroll: value("scroll") };
}

// Puts the form in DeskThing, with the current values so an update doesn't reset them.
export function publishSettings(now: Settings) {
  const form = Object.fromEntries(Object.entries(FORM).map(([key, s]) => [key, { ...s, value: now[key as keyof Settings] }]));
  void DeskThing.initSettings(form as unknown as AppSettings);
}
