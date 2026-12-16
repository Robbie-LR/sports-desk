// The ways leagues group their games: football by week, the others by day.
import type { LeagueInfo, Period } from "../shared/types";

export type When = {
  periods: Period[]; // what can be picked
  period: Period | null; // the one these games are from
  current?: string; // key of the one being played now, if this answer tells
  later: string[]; // keys of the next ones after the current one, to find a team's next game
  instead?: string; // this isn't the one to show now: ask for this one
  long?: boolean; // it goes on for weeks, so its games are listed by date
  over?: boolean; // the season has ended
};

export type Schedule = {
  day: (start: Date) => string; // which day a game is on, in a few letters, or "" if all are on the same one
  words: Pick<LeagueInfo, "pickTitle" | "nowText" | "emptyText" | "pickerColumns">;
  query: (key?: string) => string; // for ESPN's scoreboard; no key means the current period
  read: (scoreboard: any, key?: string) => When;
};

const weekday = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short" });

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
  day: weekday,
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

// ---------- by week, then all bowls together ----------

// College football. ESPN has all bowls and playoff games in one "week" of a month and a half,
// and the playoff games once more on their own.
const BOWLS = "3-1";

export const byWeekAndBowls: Schedule = {
  day: (start) => {
    const days = (start.getTime() - Date.now()) / 86_400_000;
    return days > 6 || days < -6 ? `${start.getMonth() + 1}/${start.getDate()}` : weekday(start);
  },
  words: { ...byWeek.words, nowText: "Now" }, // the bowls are one "week" that takes six
  // Without the limit ESPN leaves out most of the games.
  query: (key) => `${byWeek.query(key) || "?"}&groups=80&limit=300`.replace("?&", "?"),
  read: (data, asked) => {
    const when = byWeek.read(data, asked);
    const post = data?.leagues?.[0]?.calendar?.find((part: any) => part.value === "3");
    const periods = when.periods.filter((p) => !p.key.startsWith("3-"));
    if (Date.parse(post?.startDate) <= Date.now()) {
      for (const e of post.entries ?? []) {
        const bowls = `3-${e.value}` === BOWLS;
        periods.push({ key: `3-${e.value}`, label: bowls ? "Bowl season" : e.label, big: e.label, small: e.detail ?? "" });
      }
    }
    const key = asked ?? when.period?.key;
    const type = data?.season?.type;
    // After the regular season, stay on the bowls until the next one begins.
    const instead = !asked && (type === 3 || type === 4) && key !== BOWLS ? BOWLS : undefined;
    return {
      ...when,
      periods,
      period: periods.find((p) => p.key === key) ?? when.period,
      current: instead ?? when.current,
      instead,
      long: key?.startsWith("3-"),
    };
  },
};

// ---------- by day ----------

// Last night's scores stay until 11 AM Eastern, then the new day begins. Keys are dates
// in Eastern time, which is what ESPN goes by: "2026-12-16".
const NEW_DAY_HOUR = 11;
const dayInEast = (hoursAgo: number) =>
  new Date(Date.now() - hoursAgo * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
const today = () => dayInEast(NEW_DAY_HOUR);

const PICKER_DAYS = 28; // four rows of seven, with the current day near the middle
const DAYS_BEFORE = 13;
const LATER_DAYS = 8;

function dayPeriod(key: string): Period {
  const [y, m, d] = key.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const month = date.toLocaleDateString("en-US", { month: "short" });
  return { key, label: `${weekday(date)} ${m}/${d}`, big: String(d), small: key === dayInEast(0) ? "Today" : `${weekday(date)}, ${month}` };
}

// The days with games. Baseball has so many that ESPN's calendar lists the days without instead.
function gameDays(data: any): string[] {
  const cal = data?.leagues?.[0];
  const listed: string[] = (cal?.calendar ?? []).map((d: any) => String(d).slice(0, 10));
  if (cal?.calendarIsWhitelist !== false) return listed;
  const out: string[] = [];
  const off = new Set(listed);
  const end = Date.parse(cal.calendarEndDate) - 8 * 3_600_000; // it ends at night, on the date after the last day
  for (let t = Date.parse(String(cal.calendarStartDate).slice(0, 10)); t <= end; t += 86_400_000) {
    const day = new Date(t).toISOString().slice(0, 10);
    if (!off.has(day)) out.push(day);
  }
  return out;
}

export const byDay: Schedule = {
  day: () => "",
  words: { pickTitle: "Pick a day", nowText: "", emptyText: "No games this day", pickerColumns: 7 },
  query: (key) => `?dates=${(key ?? today()).replace(/-/g, "")}`,
  read: (data, asked) => {
    const days = gameDays(data);
    const now = today();
    // A safeguard, should games be added (such as the playoffs) before its calendar has them.
    if (!asked && data?.events?.length && !days.includes(now)) {
      days.push(now);
      days.sort();
    }
    let at = days.findIndex((d) => d >= now);
    const over = at < 0;
    if (over) at = days.length - 1; // show its last day
    const current = days[at] ?? now;
    const from = Math.max(0, Math.min(at - DAYS_BEFORE, days.length - PICKER_DAYS));
    return {
      periods: days.slice(from, from + PICKER_DAYS).map(dayPeriod),
      period: dayPeriod(asked ?? current),
      current,
      later: days.slice(at + 1, at + 1 + LATER_DAYS),
      instead: !asked && current !== now ? current : undefined,
      over,
    };
  },
};
