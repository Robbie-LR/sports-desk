// Hockey, live: who is on a power play, how many skaters each team has, and how long it lasts.
// ESPN's scoreboard only says "power play", so this follows the penalties in the game summary
// (which a live followed game loads anyway): each one's length, two at most in the box at once
// per team, matching penalties called together cancelling out, and a power-play goal ending a
// minor early.

import type { PowerPlay } from "../shared/types";

const PERIOD = 20 * 60;
const OT_REGULAR = 5 * 60; // the regular season's overtime, 3 on 3

// Not served short-handed: fights and misconducts (as for the alerts), and a penalty shot,
// which is taken instead ("PS-Hooking on breakaway").
const NO_POWER_PLAY = /Fighting|Misconduct|Penalty Shot/i;

type Side = "away" | "home";
type Penalty = { side: Side; minutes: number };
// In the box: until `end`, then `rest` more seconds for the second half of a double minor.
type Serving = { end: number; rest: number; major: boolean };

// Seconds since the game began, from a period and the time gone in it.
const elapsed = (period: number, gone: number) => (period - 1) * PERIOD + gone;
const seconds = (clock: string) => {
  const m = clock.match(/^(\d+):(\d\d)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
};

// Now, from the scoreboard's status: "12:34 - 2nd" (time left), "12:34 - OT", "End of 2nd".
export function gameTime(detail: string, playoffs: boolean): number | undefined {
  const periodOf = (p: string) => {
    if (/^OT$/i.test(p)) return 4;
    const ot = p.match(/^(\d+)OT$/i);
    if (ot) return 3 + Number(ot[1]);
    const n = parseInt(p, 10);
    return n >= 1 ? n : NaN;
  };
  const live = detail.match(/^(\d+:\d\d)\s*-\s*(\S+)/);
  if (live) {
    const period = periodOf(live[2]);
    const length = period === 4 && !playoffs ? OT_REGULAR : PERIOD;
    return isNaN(period) ? undefined : elapsed(period, length - seconds(live[1]));
  }
  const end = detail.match(/^End of (?:the )?(\S+)/i);
  if (end) {
    const period = periodOf(end[1]);
    return isNaN(period) ? undefined : elapsed(period, period === 4 && !playoffs ? OT_REGULAR : PERIOD);
  }
  return undefined;
}

// The power play `now` (seconds since the start), from ESPN's summary plays. `ids` are the
// teams' ESPN numbers. Nothing when both teams are at full strength.
export function powerPlayAt(plays: any[], ids: Record<Side, string>, now: number, playoffs: boolean): PowerPlay | undefined {
  const sideOf = (id: unknown): Side | undefined => (String(id) === ids.away ? "away" : String(id) === ids.home ? "home" : undefined);
  const timeOf = (p: any) => elapsed(Number(p.period?.number) || 0, seconds(String(p.clock?.displayValue ?? "")));
  const otOnly = (t: number) => !playoffs && t >= 3 * PERIOD; // 3 on 3
  if (!playoffs && now >= 3 * PERIOD + OT_REGULAR) return undefined; // the shootout

  // The penalties and goals in order, those at the same moment together.
  type Moment = { t: number; penalties: Penalty[]; goals: Side[] };
  const moments: Moment[] = [];
  for (const p of plays) {
    const t = timeOf(p);
    if (!isFinite(t) || t > now) continue;
    const side = sideOf(p.team?.id);
    if (!side) continue;
    const minutes = Number(p.type?.penaltyMinutes) || 0;
    const isPenalty = minutes > 0 && (p.isPenalty !== false || p.type?.penaltyType);
    const counts = isPenalty && [2, 4, 5].includes(minutes) && !NO_POWER_PLAY.test(String(p.type?.text ?? "")) && !/\bPS-/.test(String(p.text ?? ""));
    const goal = !!p.scoringPlay && Number(p.period?.number) <= (playoffs ? 99 : 4);
    if (!counts && !goal) continue;
    let m = moments[moments.length - 1];
    if (!m || m.t !== t) moments.push((m = { t, penalties: [], goals: [] }));
    if (counts) m.penalties.push({ side, minutes });
    if (goal) m.goals.push(side);
  }

  const box: Record<Side, Serving[]> = { away: [], home: [] };
  const waiting: Record<Side, Serving[]> = { away: [], home: [] }; // a third penalty waits for a seat
  // Run the clock to `t`: penalties end (or go on to their second half), and those waiting sit.
  const runTo = (t: number) => {
    for (const side of ["away", "home"] as Side[]) {
      for (;;) {
        const next = box[side].reduce<Serving | undefined>((a, s) => (!a || s.end < a.end ? s : a), undefined);
        if (!next || next.end > t) break;
        if (next.rest > 0) {
          next.end += next.rest;
          next.rest = 0;
          continue;
        }
        box[side].splice(box[side].indexOf(next), 1);
        const sit = waiting[side].shift();
        if (sit) {
          const length = sit.end; // while waiting, `end` holds the length
          box[side].push({ ...sit, end: next.end + length });
        }
      }
    }
  };
  const sit = (side: Side, minutes: number, t: number) => {
    const s: Serving = minutes === 4 ? { end: 120, rest: 120, major: false } : { end: minutes * 60, rest: 0, major: minutes === 5 };
    if (box[side].length < 2) box[side].push({ ...s, end: t + s.end });
    else waiting[side].push(s);
  };
  const skaters = (t: number): Record<Side, number> => {
    const [a, h] = [box.away.length, box.home.length];
    if (otOnly(t)) return { away: 3 + Math.max(0, h - a), home: 3 + Math.max(0, a - h) };
    return { away: 5 - a, home: 5 - h };
  };

  for (const m of moments) {
    runTo(m.t);
    // A goal by the team with more skaters ends the earliest minor it was playing against
    // (for a double minor, its first half).
    for (const scorer of m.goals) {
      const n = skaters(m.t);
      const other: Side = scorer === "away" ? "home" : "away";
      if (n[scorer] <= n[other]) continue;
      const minor = box[other].filter((s) => !s.major).sort((a, b) => a.end - b.end)[0];
      if (!minor) continue;
      if (minor.rest > 0) {
        minor.end = m.t + minor.rest;
        minor.rest = 0;
      } else minor.end = m.t;
      runTo(m.t);
    }
    // Penalties together: those of the same length cancel out, team against team. One minor
    // each with both teams full is the exception: they play 4 on 4.
    const of = (side: Side) => m.penalties.filter((p) => p.side === side).map((p) => p.minutes);
    const [away, home] = [of("away"), of("home")];
    const full = !box.away.length && !box.home.length;
    if (full && !otOnly(m.t) && away.length === 1 && home.length === 1 && away[0] === 2 && home[0] === 2) {
      sit("away", 2, m.t);
      sit("home", 2, m.t);
      continue;
    }
    for (const minutes of [...away]) {
      const i = home.indexOf(minutes);
      if (i < 0) continue;
      home.splice(i, 1);
      away.splice(away.indexOf(minutes), 1);
    }
    away.forEach((minutes) => sit("away", minutes, m.t));
    home.forEach((minutes) => sit("home", minutes, m.t));
  }
  runTo(now);

  const n = skaters(now);
  const base = otOnly(now) ? 3 : 5;
  if (n.away === base && n.home === base) return undefined;
  const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, "0")}`;
  // How long until the short team gets a player back.
  const soonest = (side: Side) => Math.min(...box[side].map((s) => s.end + s.rest));
  if (n.away === n.home) {
    const left = Math.min(soonest("away"), soonest("home")) - now;
    return left > 0 ? { team: null, skaters: `${n.away} on ${n.home}`, left: clock(left) } : undefined;
  }
  const up: Side = n.away > n.home ? "away" : "home";
  const down: Side = up === "away" ? "home" : "away";
  // In overtime the team up may have no one in the box: it is the other team's penalty.
  const left = (box[down].length ? soonest(down) : soonest(up)) - now;
  if (!(left > 0)) return undefined;
  return { team: up, skaters: `${n[up]} on ${n[down]}`, left: clock(left) };
}
