// Basketball, live: each team's fouls in this period, whether it is in the bonus, and its
// timeouts left. ESPN's scoreboard has none of this, so it is counted from the plays in the game
// summary (which a live followed game loads anyway).

import type { HoopsLine, HoopsSide } from "../shared/types";

type Side = "away" | "home";

// The rules that differ. The NBA counts fouls per quarter: a team's 5th gives the other team
// free throws, its 4th in an overtime, and in the last two minutes of a period its 2nd there.
// Men's college basketball counts them per half (overtime goes with the 2nd): from the 7th the
// other team shoots one-and-one ("bonus"), from the 10th two ("double bonus").
type Rules = {
  halves: boolean;
  bonus: (fouls: number, lastTwo: number, overtime: boolean) => HoopsSide["bonus"];
  counts: (type: string) => boolean; // which fouls are team fouls
  timeouts: (used: Used, period: number, secondsLeft: number) => number;
};
// Timeouts used by one team: in the game, and in this period, and in its last 3 minutes.
type Used = { game: number; regulation: number; period: number; lastThree: number };

const NOT_TEAM_FOUL = /Technical|Turnover|Double/i;

const NBA: Rules = {
  halves: false,
  bonus: (fouls, lastTwo, overtime) => (fouls >= (overtime ? 4 : 5) || lastTwo >= 2 ? "bonus" : ""),
  // Offensive fouls don't count toward the NBA's limit.
  counts: (type) => /foul/i.test(type) && !NOT_TEAM_FOUL.test(type) && !/Offensive/i.test(type),
  // 7 a game, at most 4 in the 4th quarter and 2 in its last 3 minutes; 2 in each overtime.
  timeouts: (used, period, left) => {
    if (period > 4) return Math.max(0, 2 - used.period);
    let n = 7 - used.regulation;
    if (period === 4) n = Math.min(n, 4 - used.period, left <= 180 ? 2 - used.lastThree : Infinity);
    return Math.max(0, n);
  },
};

const COLLEGE: Rules = {
  halves: true,
  bonus: (fouls) => (fouls >= 10 ? "double" : fouls >= 7 ? "bonus" : ""),
  counts: (type) => /foul/i.test(type) && !NOT_TEAM_FOUL.test(type),
  // 4 a game, and one more in each overtime; unused ones carry over.
  timeouts: (used, period) => Math.max(0, 4 + Math.max(0, period - 2) - used.game),
};

export const rulesOf = (league: string): Rules | undefined =>
  league === "nba" ? NBA : league === "mens-college-basketball" ? COLLEGE : undefined;

// "11:41" or "34.5": seconds left in the period.
const secondsLeft = (clock: string) => {
  const m = clock.match(/^(\d+):(\d\d)/);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const s = parseFloat(clock);
  return isFinite(s) ? s : NaN;
};

// Now, from the scoreboard's status ("11:41 - 2nd", "34.5 - 4th", "2:10 - OT", "1:00 - 2OT").
// Nothing at a break: the fouls start over and the line would only be in the way.
export function hoopsNow(detail: string, halves: boolean): { period: number; left: number } | undefined {
  const m = detail.match(/^(\d+:\d\d|\d+(?:\.\d)?) - (\S+)/);
  if (!m) return undefined;
  const regulation = halves ? 2 : 4;
  const p = m[2];
  const ot = p.match(/^(\d*)OT$/i);
  const period = ot ? regulation + (Number(ot[1]) || 1) : parseInt(p, 10);
  return period >= 1 ? { period, left: secondsLeft(m[1]) } : undefined;
}

export function hoopsAt(plays: any[], ids: Record<Side, string>, now: { period: number; left: number }, rules: Rules): HoopsLine {
  const sideOf = (id: unknown): Side | undefined => (String(id) === ids.away ? "away" : String(id) === ids.home ? "home" : undefined);
  const regulation = rules.halves ? 2 : 4;
  // The stretch the fouls count in: this quarter, or this half with any overtime.
  const inStretch = (period: number) =>
    rules.halves ? (now.period >= 2 ? period >= 2 : period === 1) : period === now.period;
  const fouls = { away: 0, home: 0 };
  const lastTwo = { away: 0, home: 0 };
  const used: Record<Side, Used> = { away: { game: 0, regulation: 0, period: 0, lastThree: 0 }, home: { game: 0, regulation: 0, period: 0, lastThree: 0 } };
  for (const p of plays) {
    const period = Number(p.period?.number) || 0;
    if (period > now.period) continue;
    const side = sideOf(p.team?.id);
    if (!side) continue;
    const type = String(p.type?.text ?? "");
    const left = secondsLeft(String(p.clock?.displayValue ?? ""));
    if (rules.counts(type) && inStretch(period)) {
      fouls[side]++;
      if (period === now.period && left <= 120) lastTwo[side]++;
    }
    if (/timeout/i.test(type) && !/official|tv/i.test(type)) {
      const u = used[side];
      u.game++;
      if (period <= regulation) u.regulation++;
      if (period === now.period) {
        u.period++;
        if (left <= 180) u.lastThree++;
      }
    }
  }
  const overtime = now.period > regulation;
  // A team is in the bonus when the other team's fouls give it free throws.
  const side = (me: Side, other: Side): HoopsSide => ({
    fouls: fouls[me],
    bonus: rules.bonus(fouls[other], lastTwo[other], overtime),
    timeouts: rules.timeouts(used[me], now.period, now.left),
  });
  return { away: side("away", "home"), home: side("home", "away") };
}
