// The two ways leagues group their games: the NFL by week, the others by day.
import type { LeagueInfo, Period } from "../shared/types";

export type When = {
  periods: Period[]; // what can be picked
  period: Period | null; // the one these games are from
  current?: string; // key of the one being played now, if this answer tells
  later: string[]; // keys of the next ones after the current one, to find a team's next game
  instead?: string; // nothing is played now: ask for this one
};

export type Schedule = {
  sameDay: boolean; // all games of a period are on one day
  words: Pick<LeagueInfo, "pickTitle" | "nowText" | "emptyText" | "pickerColumns">;
  query: (key?: string) => string; // for ESPN's scoreboard; no key means the current period
  read: (scoreboard: any, key?: string) => When;
};

// ---------- by week ----------

// Every week that can be picked: the regular season, plus each playoff round once it
// begins (before that ESPN only has placeholders for its games).
// A key is ESPN's season type and number: "2-14" is regular season week 14, "3-1" is Wild Card.
function listWeeks(data: any): Period[] {
  const out: Period[] = [];
  for (const part of data?.leagues?.[0]?.calendar ?? []) {
    if (part.value !== "2" && part.value !== "3") continue;
    for (const e of part.entries ?? []) {
      if (part.value === "3" && !(Date.parse(e.startDate) <= Date.now())) continue;
      const label = String(e.alternateLabel ?? e.label).replace(" Round", "").replace("Conference Championship", "Conf. Champ.");
      out.push({ key: `${part.value}-${e.value}`, label, big: label.replace(/^Week /, ""), small: e.detail ?? "" });
    }
  }
  return out;
}

export const byWeek: Schedule = {
  sameDay: false,
  words: { pickTitle: "Pick a week", nowText: "This week", emptyText: "No games this week", pickerColumns: 6 },
  query: (key) => {
    const [type, n] = key?.split("-") ?? [];
    return key ? `?seasontype=${type}&week=${n}` : "";
  },
  read: (data, asked) => {
    const periods = listWeeks(data);
    const n = data?.week?.number;
    const key = `${data?.season?.type}-${n}`;
    // The preseason isn't in the list, so it gets a plain label.
    const period = periods.find((w) => w.key === key) ?? (n ? { key, label: `Week ${n}`, big: String(n), small: "" } : null);
    return { periods, period, current: asked ? undefined : period?.key ?? "", later: [] };
  },
};

// ---------- by day ----------

// Last night's scores stay until 11 AM Eastern, then the new day begins. Keys are dates
// in Eastern time, which is what ESPN goes by: "2026-12-16".
const NEW_DAY_HOUR = 11;
const today = () =>
  new Date(Date.now() - NEW_DAY_HOUR * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

const PICKER_DAYS = 28; // four rows of seven, with the current day near the middle
const DAYS_BEFORE = 13;
const LATER_DAYS = 8;

function dayPeriod(key: string): Period {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const weekday = date.toLocaleDateString("en-US", { weekday: "short" });
  const month = date.toLocaleDateString("en-US", { month: "short" });
  return { key, label: `${weekday} ${m}/${d}`, big: String(d), small: `${weekday}, ${month}` };
}

export const byDay: Schedule = {
  sameDay: true,
  words: { pickTitle: "Pick a day", nowText: "Today", emptyText: "No games this day", pickerColumns: 7 },
  query: (key) => `?dates=${(key ?? today()).replace(/-/g, "")}`,
  read: (data, asked) => {
    // ESPN's calendar only has days with games.
    const days: string[] = (data?.leagues?.[0]?.calendar ?? []).map((d: any) => String(d).slice(0, 10));
    const now = today();
    // A safeguard, should games be added (such as the playoffs) before its calendar has them.
    if (!asked && data?.events?.length && !days.includes(now)) {
      days.push(now);
      days.sort();
    }
    let at = days.findIndex((d) => d >= now);
    if (at < 0) at = days.length - 1; // the season is over: show its last day
    const current = days[at] ?? now;
    const from = Math.max(0, Math.min(at - DAYS_BEFORE, days.length - PICKER_DAYS));
    return {
      periods: days.slice(from, from + PICKER_DAYS).map(dayPeriod),
      period: dayPeriod(asked ?? current),
      current,
      later: days.slice(at + 1, at + 1 + LATER_DAYS),
      instead: !asked && current !== now ? current : undefined,
    };
  },
};
