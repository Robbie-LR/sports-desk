// The settings shown in the DeskThing app on the PC. DeskThing draws the form, keeps the
// values, and reports every change.
import { DeskThing } from "@deskthing/server";
import { SETTING_TYPES, type AppSettings } from "@deskthing/types";
import type { CardColors, ScrollSpeed } from "../shared/types";
import { ALL, ALL_NAME } from "./all";
import { LEAGUES } from "./leagues";

export type Settings = { firstLeague: string; scroll: ScrollSpeed; cardColors: CardColors; liveEvery: string; idleEvery: string };

// How often ESPN is asked for the scores, in milliseconds.
export const pollRates = (s: Settings) => ({ live: Number(s.liveEvery) * 1000, idle: Number(s.idleEvery) * 60_000 });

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
  cardColors: {
    id: "cardColors",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "Team colors on the game card",
    description: "How the two teams' colors meet at the top of the big game card, on home and on the full screen.",
    value: "line",
    options: [
      { label: "Split by a slanted line", value: "line" },
      { label: "Soft blend from one color to the other", value: "blend" },
    ],
  },
  liveEvery: {
    id: "liveEvery",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "Updates during games",
    description: "How often the scores are checked while a game is being played.",
    value: "30",
    options: [
      { label: "Every 15 seconds", value: "15" },
      { label: "Every 30 seconds", value: "30" },
      { label: "Every minute", value: "60" },
      { label: "Every 2 minutes", value: "120" },
    ],
  },
  idleEvery: {
    id: "idleEvery",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "Updates before games start",
    description: "How often the scores are checked while no game is being played. From 15 minutes before a game starts, they are checked every minute.",
    value: "10",
    options: [
      { label: "Every minute", value: "1" },
      { label: "Every 2 minutes", value: "2" },
      { label: "Every 5 minutes", value: "5" },
      { label: "Every 10 minutes", value: "10" },
      { label: "Every 15 minutes", value: "15" },
      { label: "Every 30 minutes", value: "30" },
    ],
  },
};

// The values in what DeskThing saved or reported, with the defaults for anything missing.
export function readSettings(saved: any): Settings {
  const value = (key: keyof Settings) => {
    const v = saved?.[key]?.value;
    return FORM[key].options.some((o) => o.value === v) ? v : FORM[key].value;
  };
  return {
    firstLeague: value("firstLeague"),
    scroll: value("scroll"),
    cardColors: value("cardColors"),
    liveEvery: value("liveEvery"),
    idleEvery: value("idleEvery"),
  };
}

// Puts the form in DeskThing, with the current values so an update doesn't reset them.
export function publishSettings(now: Settings) {
  const form = Object.fromEntries(Object.entries(FORM).map(([key, s]) => [key, { ...s, value: now[key as keyof Settings] }]));
  void DeskThing.initSettings(form as unknown as AppSettings);
}
