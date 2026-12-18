// The settings shown in the DeskThing app on the PC. DeskThing draws the form, keeps the
// values, and reports every change.
import { DeskThing } from "@deskthing/server";
import { SETTING_TYPES, type AppSettings } from "@deskthing/types";
import type { AlertKind, AlertStyle, CardColors, ScrollSpeed } from "../shared/types";
import { ALL, ALL_NAME } from "./all";
import { LEAGUES } from "./leagues";

export type AlertGames = "mine" | "all" | "top25" | "off";

export type Settings = {
  firstLeague: string;
  scroll: ScrollSpeed;
  cardColors: CardColors;
  liveEvery: string;
  idleEvery: string;
  alertGames: AlertGames;
  alertCollege: AlertGames;
  alertMoments: AlertKind[];
  alertNhl: AlertGames;
  alertNhlMoments: AlertKind[];
  alertNba: AlertGames;
  alertNbaMoments: AlertKind[]; // also college basketball's
  alertCollegeHoops: AlertGames;
  alertMlb: AlertGames;
  alertMlbMoments: AlertKind[];
  alertStyle: AlertStyle;
  alertSeconds: string;
};

type Single = Exclude<keyof Settings, "alertMoments" | "alertNhlMoments" | "alertNbaMoments" | "alertMlbMoments">;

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
  alertGames: {
    id: "alertGames",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "NFL alerts",
    description:
      "Shows a touchdown, a turnover or the end of a quarter on the Car Thing as it happens, whatever screen is open. They come with the scores, so up to the update rate during games after TV.",
    value: "mine",
    options: [
      { label: "For my NFL teams' games", value: "mine" },
      { label: "For every NFL game", value: "all" },
      { label: "Off", value: "off" },
    ],
  },
  alertCollege: {
    id: "alertCollege",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "College football alerts",
    description: "The same alerts for college football, with the moments, look and length chosen for the NFL.",
    value: "mine",
    options: [
      { label: "For my college teams' games", value: "mine" },
      { label: "For my teams and any Top 25 team's game", value: "top25" },
      { label: "Off", value: "off" },
    ],
  },
  alertNhl: {
    id: "alertNhl",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "NHL alerts",
    description: "Goals, power plays and the end of each period, with the look and length chosen above.",
    value: "mine",
    options: [
      { label: "For my NHL teams' games", value: "mine" },
      { label: "For every NHL game", value: "all" },
      { label: "Off", value: "off" },
    ],
  },
  alertNba: {
    id: "alertNba",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "NBA alerts",
    description: "Runs, close finishes and the end of each quarter, with the look and length chosen above.",
    value: "mine",
    options: [
      { label: "For my NBA teams' games", value: "mine" },
      { label: "For every NBA game", value: "all" },
      { label: "Off", value: "off" },
    ],
  },
  alertCollegeHoops: {
    id: "alertCollegeHoops",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "College basketball alerts",
    description: "The same moments as the NBA, for the men's college games.",
    value: "mine",
    options: [
      { label: "For my college basketball teams' games", value: "mine" },
      { label: "For my teams and any Top 25 team's game", value: "top25" },
      { label: "Off", value: "off" },
    ],
  },
  alertMlb: {
    id: "alertMlb",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "MLB alerts",
    description: "Runs, home runs, a no-hitter late in a game, extra innings and the final score, with the look and length chosen above.",
    value: "mine",
    options: [
      { label: "For my MLB teams' games", value: "mine" },
      { label: "For every MLB game", value: "all" },
      { label: "Off", value: "off" },
    ],
  },
  alertStyle: {
    id: "alertStyle",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "How alerts look",
    description: "Any button or a tap on the alert clears it early.",
    value: "banner",
    options: [
      { label: "Banner across the top", value: "banner" },
      { label: "Whole screen", value: "full" },
      { label: "Small card in the corner", value: "corner" },
      { label: "Strip along the bottom", value: "strip" },
      { label: "Whole screen for touchdowns and turnovers, banner for the rest", value: "mixed" },
    ],
  },
  alertSeconds: {
    id: "alertSeconds",
    version: "1",
    type: SETTING_TYPES.SELECT,
    label: "How long alerts stay up",
    description: "Alerts that come at the same time are shown one after the other.",
    value: "8",
    options: [
      { label: "5 seconds", value: "5" },
      { label: "8 seconds", value: "8" },
      { label: "12 seconds", value: "12" },
      { label: "20 seconds", value: "20" },
    ],
  },
};

// Checkboxes rather than one choice.
const MOMENTS = {
  id: "alertMoments",
  version: "1",
  type: SETTING_TYPES.MULTISELECT,
  label: "What to alert on",
  description: "The moments that get an alert.",
  value: ["score", "turnover", "fumble", "quarter"] as AlertKind[],
  options: [
    { label: "Scores: touchdowns, field goals, safeties", value: "score" },
    { label: "Turnovers: interceptions and lost fumbles", value: "turnover" },
    { label: "Fumbles the team gets back", value: "fumble" },
    { label: "End of each quarter, halftime and the final score", value: "quarter" },
  ],
};

const NHL_MOMENTS = {
  id: "alertNhlMoments",
  version: "1",
  type: SETTING_TYPES.MULTISELECT,
  label: "What to alert on in the NHL",
  description: "The moments that get an alert in hockey.",
  value: ["score", "quarter"] as AlertKind[],
  options: [
    { label: "Goals", value: "score" },
    { label: "Power plays", value: "powerplay" },
    { label: "End of each period and the final score", value: "quarter" },
  ],
};

const NBA_MOMENTS = {
  id: "alertNbaMoments",
  version: "2", // 2: also for college basketball, so a new label and place in the form
  type: SETTING_TYPES.MULTISELECT,
  label: "What to alert on in basketball",
  description: "The moments that get an alert in NBA and college games. The last two minutes are of the 4th quarter, or of the 2nd half in college.",
  value: ["run", "close", "lead", "quarter"] as AlertKind[],
  options: [
    { label: "A 10-0 run", value: "run" },
    { label: "A close game (within 5) with 2 minutes left", value: "close" },
    { label: "Go-ahead and tying baskets in the last 2 minutes", value: "lead" },
    { label: "End of each quarter and the final score", value: "quarter" },
  ],
};

const MLB_MOMENTS = {
  id: "alertMlbMoments",
  version: "1",
  type: SETTING_TYPES.MULTISELECT,
  label: "What to alert on in MLB",
  description: "The moments that get an alert in baseball. Runs covers home runs and lead changes too; tick those alone for fewer alerts.",
  value: ["score", "nohit", "quarter"] as AlertKind[],
  options: [
    { label: "Every run", value: "score" },
    { label: "Home runs", value: "homer" },
    { label: "Go-ahead and tying runs", value: "lead" },
    { label: "A no-hitter or perfect game after the 7th and 8th", value: "nohit" },
    { label: "Extra innings and the final score", value: "quarter" },
  ],
};

// Ticked boxes in the form's order; unticking all of them is allowed: no alerts.
const ticked = (list: { value: AlertKind[]; options: { value: string }[] }, picked: unknown) =>
  Array.isArray(picked) ? list.options.map((o) => o.value as AlertKind).filter((k) => picked.includes(k)) : list.value;

// The values in what DeskThing saved or reported, with the defaults for anything missing.
export function readSettings(saved: any): Settings {
  const value = (key: Single) => {
    const v = saved?.[key]?.value;
    return FORM[key].options.some((o) => o.value === v) ? v : FORM[key].value;
  };
  return {
    firstLeague: value("firstLeague"),
    scroll: value("scroll"),
    cardColors: value("cardColors"),
    liveEvery: value("liveEvery"),
    idleEvery: value("idleEvery"),
    alertGames: value("alertGames"),
    alertCollege: value("alertCollege"),
    alertStyle: value("alertStyle"),
    alertSeconds: value("alertSeconds"),
    alertMoments: ticked(MOMENTS, saved?.alertMoments?.value),
    alertNhl: value("alertNhl"),
    alertNhlMoments: ticked(NHL_MOMENTS, saved?.alertNhlMoments?.value),
    alertNba: value("alertNba"),
    alertNbaMoments: ticked(NBA_MOMENTS, saved?.alertNbaMoments?.value),
    alertCollegeHoops: value("alertCollegeHoops"),
    alertMlb: value("alertMlb"),
    alertMlbMoments: ticked(MLB_MOMENTS, saved?.alertMlbMoments?.value),
  };
}

// Puts the form in DeskThing, with the current values so an update doesn't reset them.
export function publishSettings(now: Settings) {
  const form: Record<string, unknown> = {};
  for (const [key, s] of Object.entries(FORM)) {
    form[key] = { ...s, value: now[key as Single] };
    if (key === "alertCollege") form.alertMoments = { ...MOMENTS, value: now.alertMoments }; // listed under it
    if (key === "alertNhl") form.alertNhlMoments = { ...NHL_MOMENTS, value: now.alertNhlMoments };
    if (key === "alertCollegeHoops") form.alertNbaMoments = { ...NBA_MOMENTS, value: now.alertNbaMoments };
    if (key === "alertMlb") form.alertMlbMoments = { ...MLB_MOMENTS, value: now.alertMlbMoments };
  }
  void DeskThing.initSettings(form as unknown as AppSettings);
}
