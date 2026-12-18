// Football, NHL, basketball and MLB alerts: a score, a turnover, a fumble, a power play, a run, a
// close finish, a no-hitter or the end of a quarter or period, sent to the Car Thing as it happens. One of these per league keeps
// its own watch on the live games, apart from the feeds, so alerts come whatever league or
// screen is open. ESPN writes college
// plays a little differently ("#6 D.Alston", "recovered by TULSA"); judge() reads both.
//
// ESPN numbers every play of a game. Each poll asks how many there are, reads only the new ones,
// and sends an alert for each play that is one of the moments picked in the settings. Plays
// from before a game was first seen never alert, so starting up mid-game doesn't replay it.
import { DeskThing } from "@deskthing/server";
import type { Alert, AlertKind, AlertSide, Game, Team } from "../shared/types";
import { MSG } from "../shared/types";
import * as espn from "./espn";
import type { League } from "./league";
import type { AlertGames, Settings } from "./settings";

const IDLE_MAX_MS = 5 * 60_000; // between games, look for one starting at least this often
const SOON_MS = 60_000; // a game starts within 15 minutes
const TEAMS_EVERY_MS = 24 * 60 * 60_000;

// ---------- what a play is ----------

// ESPN's "B.Purdy", "A.St. Brown", "J.Smith-Njigba", "Ja.Chase", "D.Moore Jr.": the later words
// need a small second letter, so a team ("at MIN") or a capital word ("INTERCEPTED") isn't taken in.
const NAME = String.raw`[A-Z][a-z]{0,2}\.[A-Z][A-Za-z'\-]*\.?(?: [A-Z][a-z][A-Za-z'\-]*\.?)*(?: (?:II|III|IV)\b)?`;
// College plays put the jersey number first: "#6 D.Alston".
const NUM = String.raw`(?:#\d+ )?`;
// "Jason Wright" or "T. Woodgett" to "J.Wright"; "MJ Stroud" stays as it is.
// Also "Jean-Gabriel Pageau", "K'Andre Miller", "Charle-Edouard D'Astous"; "T.J. Hughes" stays too.
const initial = (name: string) => name.trim().replace(/^([A-Z])(?:[a-z'’][\w'’]*)?(?:-[A-Z][\w'’]*)?\.?\s+(?=[A-Z])/, "$1.");
const yds = (n: string) => `${n} ${n === "1" || n === "-1" ? "yd" : "yds"}`;
const first = (text: string, re: RegExp) => text.match(re)?.[1] ?? "";

export const ordinal = (period: number) => (period <= 4 ? `${period}${["", "st", "nd", "rd", "th"][period]}` : period === 5 ? "OT" : `${period - 4}OT`);

// College's formation notes at the start of a play: "No Huddle-Shotgun", "Shotgun", "Pistol".
const FORMATION = /^(?:(?:No Huddle|Shotgun|Pistol|Under Center|Wildcat)[- ]?)+\s*/i;

// The first sentence, without ESPN's formation and clock notes, for a play that matched nothing
// better. A sentence ends after a word, not after an initial such as "B. Baker".
const plain = (text: string) =>
  text
    .replace(/^(\([^)]*\)\s*)+/, "")
    .replace(FORMATION, "")
    .split(/(?<=[a-z]{2})\.\s/)[0]
    .replace(/#\d+ /g, "")
    .slice(0, 60);

// "B.Purdy to C.McCaffrey, 50 yds", "J.Mason, 3-yd run", "A.Borregales, 47 yards", ...
// The NFL writes "B.Purdy pass short right to C.McCaffrey for 50 yards, TOUCHDOWN"; college
// either "#2 L.Varnes pass complete short left to #13 D.Gary caught at TULSA05, for 9 yards to
// the TULSA00 TOUCHDOWN" or, for some plays, "Brayden Munroe 6 Yd pass from Landon Varnes (Kick)".
export function scoreDetail(text: string): string {
  const pass = text.match(new RegExp(`(${NAME}) pass .*? to ${NUM}(${NAME}) .*?for (-?\\d+) yards?`));
  if (pass && /TOUCHDOWN/.test(text)) return `${pass[1]} to ${pass[2]}, ${yds(pass[3])}`;
  const run = text.match(new RegExp(`^(?:\\([^)]*\\)\\s*)*(${NAME}) .*?for (-?\\d+) yards?, TOUCHDOWN`));
  if (run) return `${run[1]}, ${run[2]}-yd run`;
  const rush = text.match(new RegExp(`(${NAME}) (?:rush|run) [^,]*?for (-?\\d+) yards?[^,]*TOUCHDOWN`));
  if (rush) return `${rush[1]}, ${rush[2]}-yd run`;
  const kick = text.match(new RegExp(`(${NAME}) (\\d+) yard field goal`)) ?? text.match(new RegExp(`(${NAME}) field goal attempt from (\\d+) yards GOOD`));
  if (kick) return `${kick[1]}, ${kick[2]} yards`;
  // College's short form spells names out ("Jason Wright", "T. Woodgett"): shortened to "J.Wright".
  const shortRun = text.match(/^(.+?) (?:run|rush) for (\d+) yds?\b/i);
  if (shortRun) return `${initial(shortRun[1])}, ${shortRun[2]}-yd run`;
  const short = text.match(/^(.+?) (\d+) Yd (pass from (.+?) \(|Run|Rush|FG|Field Goal|(Fumble|Interception|Int|Punt|Kickoff) Return)/i);
  if (short) {
    const [, who, n, what, passer, back] = short;
    if (passer) return `${initial(passer)} to ${initial(who)}, ${yds(n)}`;
    if (back) return `${initial(who)}, ${n}-yd ${/^Int/i.test(back) ? "pick" : back.toLowerCase()} return`;
    return /FG|Field Goal/i.test(what) ? `${initial(who)}, ${n} yards` : `${initial(who)}, ${n}-yd run`;
  }
  const back = text.match(new RegExp(`(${NAME}) (?:for|to|return) .*?TOUCHDOWN`));
  if (back) return `${back[1]} scores`;
  const sacked = text.match(new RegExp(`(${NAME}) sacked`));
  if (sacked && /SAFETY|\bTEAM\d*00\b|[A-Z]+00\b/.test(text)) return `${sacked[1]} sacked in the end zone`;
  return plain(text); // a safety: e.g. "J.Goff sacked in End Zone for -8 yards"
}

const scoreTitle = (text: string, points: number) =>
  /TOUCHDOWN|\bTD\b/i.test(text) || points >= 6
    ? "Touchdown"
    : /field goal|\bFG\b/i.test(text)
      ? "Field goal"
      : /SAFETY/i.test(text) || points === 2
        ? "Safety"
        : "Score";

// A penalty that wipes out the play: what happened in it doesn't count.
const wipedOut = (p: espn.Play) => /NULLIFIED|\bNo Play\b/i.test(p.text) || /^Penalty$/i.test(p.type);

// Only a scoring play changes the score kept here: ESPN often lists the timeout after a
// touchdown first, already with the new score. A few are left unmarked after a review, but
// their text still says what happened.
export const scores = (p: espn.Play) =>
  p.scoring || (!wipedOut(p) && /TOUCHDOWN|field goal is GOOD|field goal attempt from \d+ yards GOOD|\bfor a TD\b|SAFETY/i.test(p.text));

type Teams = { away: Team | undefined; home: Team | undefined; byId: (id: string) => Team | undefined };
type Before = { away: number; home: number }; // the score before this play

// What a play is worth an alert for, if anything. Pure, so it can be tried on recorded plays.
export function judge(play: espn.Play, game: Pick<Game, "away" | "home">, teams: Teams, before: Before):
  | Omit<Alert, "session" | "style" | "seconds" | "away" | "home">
  | undefined {
  const { text, type } = play;
  const clock = play.clock ? `${play.clock} · ${ordinal(play.period)}` : ordinal(play.period);
  const sides = [teams.away, teams.home];
  const other = (t: Team | undefined) => sides.find((s) => s && t && s.abbr !== t.abbr);
  const offense = teams.byId(play.offense);
  const wiped = wipedOut(play);
  const points = scores(play) ? play.away + play.home - before.away - before.home : 0;
  const scored = points > 0 ? (play.away > before.away ? teams.away : teams.home) : undefined;
  const kinds: AlertKind[] = [];
  if (scored) kinds.push("score");

  // End of a quarter, the half, regulation or the game.
  if (/^End (Period|of Half|of Regulation|of Game)/i.test(type)) {
    const title = /Game/i.test(type)
      ? "Final"
      : /Half/i.test(type)
        ? "Halftime"
        : /Regulation/i.test(type)
          ? "End of regulation"
          : play.period >= 5
            ? `End of ${ordinal(play.period)}`
            : `End of the ${ordinal(play.period)}`;
    return { id: play.id, kinds: ["quarter"], big: false, title, detail: `${game.away.abbr} at ${game.home.abbr}`, clock: "" };
  }

  // Interceptions: the defense takes the ball.
  if (!wiped && (/Interception/i.test(type) || /intercepted by/i.test(text))) {
    const taker = other(offense);
    // College's short form: "B. Baker pass intercepted, MJ Stroud return for 47 yds".
    const brief = text.match(/^(.+?) pass intercepted, (.+?) return/);
    const passer = brief ? initial(brief[1]) : first(text, new RegExp(`(${NAME}) pass`));
    const picker = brief ? initial(brief[2]) : first(text, new RegExp(`(?:INTERCEPTED|intercepted) by ${NUM}(${NAME})`));
    return {
      id: play.id,
      kinds: ["turnover", ...kinds],
      big: true,
      title: scored ? "Pick six" : "Interception",
      detail: picker && passer ? `${picker} picks off ${passer}` : picker ? `${picker} picks it off` : plain(text),
      team: taker,
      clock,
    };
  }

  // Fumbles: lost if the other team recovers. On a kick the team with the ball is the receiving
  // one; ESPN lists the kicking team for it.
  if (!wiped && (/FUMBLE/i.test(text) || /Fumble/i.test(type))) {
    const kick = /Kickoff|Punt/i.test(type) || /\b(kickoff|punts?)\b.*\breturn/i.test(text);
    const fumbler = kick ? other(offense) : offense;
    // "RECOVERED by MIN-D.Turner" in the NFL, "recovered by TULSA #9 D.Collins" in college. Not
    // case-blind: that would let a name run on into "at MIN".
    const recoveries = [...text.matchAll(new RegExp(`(?:RECOVERED|recovered) by ([A-Za-z]{2,6})(?:-| +${NUM})(${NAME})`, "g"))];
    const last = recoveries[recoveries.length - 1];
    // College's text doesn't always use the team's own letters ("TULSA" for TLSA); then ESPN's
    // kind of play says who got it.
    const recoverer = last ? sides.find((s) => s?.abbr.toUpperCase() === last[1].toUpperCase()) : undefined;
    const lost = recoverer ? recoverer.abbr !== fumbler?.abbr : /Opp(onent)? Fumble Recovery|Fumble Recovery \(Opponent\)/i.test(type);
    if (lost) {
      return {
        id: play.id,
        kinds: ["turnover", ...kinds],
        big: true,
        title: scored ? "Fumble, touchdown" : "Fumble lost",
        detail: last ? `Recovered by ${last[2]}` : plain(text),
        team: recoverer ?? other(fumbler),
        clock,
      };
    }
    if (!scored) {
      // Named just before "FUMBLES", or else the ball carrier: the receiver on a catch, the
      // first player in the play otherwise.
      const who =
        first(text, new RegExp(`(${NAME}) FUMBLES`)) ||
        first(text, new RegExp(`(?:fumbled|fumble) by ${NUM}(${NAME})`)) ||
        first(text, new RegExp(`pass [^.]*? to ${NUM}(${NAME})`)) ||
        first(text, new RegExp(`${NUM}(${NAME}) (?:rush|run|sacked|scrambles|kneels)`)) ||
        first(text.replace(/^(\([^)]*\)\s*)+/, ""), new RegExp(`^(${NAME})`));
      return {
        id: play.id,
        kinds: ["fumble"],
        big: false,
        title: fumbler ? `Fumble, ${fumbler.short} keep it` : "Fumble",
        detail: who ? `${who} fumbles, recovers` : fumbler ? `${fumbler.short} fall on it` : plain(text),
        team: fumbler,
        clock,
      };
    }
  }

  if (scored) {
    const title = scoreTitle(text, points);
    // A safety from a penalty or a fumble reads badly in ESPN's own words.
    const detail = title === "Safety" && !/sacked in/.test(scoreDetail(text)) ? `2 points for ${scored.short}` : scoreDetail(text);
    return { id: play.id, kinds, big: title === "Touchdown", title, detail, team: scored, clock };
  }
  return undefined;
}

// ---------- hockey ----------

// ESPN's hockey clock counts up from 0:00; TV shows what is left. Overtime just says "OT".
const hockeyClock = (play: espn.Play) => {
  if (play.period > 3) return play.period === 4 ? "OT" : `${play.period - 3}OT`;
  const m = play.clock.match(/^(\d+):(\d\d)$/);
  const left = m ? 20 * 60 - Number(m[1]) * 60 - Number(m[2]) : NaN;
  const when = ordinal(play.period);
  return left >= 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} · ${when}` : when;
};
const hockeyPeriod = (period: number) => (period <= 3 ? `the ${ordinal(period)}` : period === 4 ? "OT" : `${period - 3}OT`);

// Not a power play: fights and misconducts don't leave a team short, and a penalty shot is
// taken instead of one ("PS-Hooking on breakaway").
const NO_POWER_PLAY = /Fighting|Misconduct|Penalty Shot/i;
const givesPowerPlay = (p: espn.Play) => p.penalty && !NO_POWER_PLAY.test(p.type) && !/\bPS-/.test(p.text);

// A shootout is period 5 with the clock stopped at 0:00 (a playoff 2nd overtime runs its clock).
// ESPN's scores on its plays count shootout goals, so they don't change the game's score here.
export const inShootout = (p: espn.Play) => p.period >= 5 && p.clock === "0:00" && !/^Period Start/i.test(p.type);
const isShootoutFinal = (p: espn.Play) => inShootout(p) && /^Game End|^End of Game/i.test(p.type);

// The final score of a game decided in a shootout, as ESPN shows it: the tie plus one for the
// team that won the shootout. `play` is the game's end, with the shootout goals as its scores.
export const shootoutFinal = (play: espn.Play, tied: Before): Before =>
  play.away > play.home ? { away: tied.away + 1, home: tied.home } : { away: tied.away, home: tied.home + 1 };
const lastName = (name: string) => name.replace(/\s*\(\d+\)\s*$/, "").trim().split(/\s+/).slice(1).join(" ") || name.trim();

// "Matvei Michkov Goal (16) Wrist Shot, assists: Noah Cates (8), Michael Bunting (4)" to
// "M.Michkov (16), from Cates, Bunting".
export function goalDetail(text: string): string {
  const m = text.match(/^(.+?) Goal \((\d+)\)/);
  if (!m) return plain(text);
  const assists = (text.match(/assists?: (.+)$/i)?.[1] ?? "")
    .split(",")
    .map(lastName)
    .filter((n) => n && !/^none$/i.test(n));
  return `${initial(m[1])} (${m[2]}), ${assists.length ? `from ${assists.join(", ")}` : "unassisted"}`;
}

// "Porter Martone Slashing against Dylan Garand served by Michael Bunting" to "P.Martone, slashing".
export function penaltyDetail(type: string, text: string): string {
  const what =
    type
      .toLowerCase()
      .split(" - ")[0]
      .replace(/^high sticking$/, "high-sticking")
      .replace(/^delaying game$/, "delay of game") +
(/double minor/i.test(text) ? ", double minor" : /major/i.test(text) ? ", major" : "");
  // The name ends where the first word of the penalty starts: "Interference - Goalkeeper" is
  // written "Goalkeeper interference" as the type.
  const lower = text.toLowerCase();
  const at = Math.min(
    ...type
      .toLowerCase()
      .split(/[\s-]+/)
      .filter((w) => w.length > 3)
      .map((w) => lower.indexOf(w))
      .filter((i) => i >= 0),
    Infinity,
  );
  const who = at > 0 && at < Infinity ? text.slice(0, at).trim() : "";
  if (/too many men/i.test(type)) return "Too many men on the ice";
  return who ? `${initial(who)}, ${what}` : what.charAt(0).toUpperCase() + what.slice(1);
}

// What a hockey play is worth an alert for, if anything. `sameTime` is the other new plays at
// the same moment: penalties called together can cancel out, so the power play is judged on all
// of them, once, at the first.
export function judgeHockey(
  play: espn.Play,
  game: Pick<Game, "away" | "home">,
  teams: Teams,
  before: Before,
  sameTime: espn.Play[],
): Omit<Alert, "session" | "style" | "seconds" | "away" | "home"> | undefined {
  const { text, type } = play;
  const matchup = `${game.away.abbr} at ${game.home.abbr}`;
  if (/^Game End|^End of Game/i.test(type)) {
    const title = isShootoutFinal(play) ? "Final in a shootout" : play.period >= 4 ? "Final in OT" : "Final";
    return { id: play.id, kinds: ["quarter"], big: false, title, detail: matchup, clock: "" };
  }
  if (inShootout(play)) return undefined; // the final says how it ended
  if (/^Period End/i.test(type)) {
    // After the 3rd or an overtime, a decided game ends with "Game End" right after: no alert here.
    if (play.period >= 3 && play.away !== play.home) return undefined;
    const title = play.period === 3 ? "End of regulation" : `End of ${hockeyPeriod(play.period)}`;
    return { id: play.id, kinds: ["quarter"], big: false, title, detail: matchup, clock: "" };
  }

  const points = play.scoring ? play.away + play.home - before.away - before.home : 0;
  if (points > 0) {
    const scored = play.away > before.away ? teams.away : teams.home;
    const title = /empty net/i.test(text)
      ? "Empty-net goal"
      : /power play/i.test(play.strength)
        ? "Power-play goal"
        : /shorthanded/i.test(play.strength)
          ? "Shorthanded goal"
          : "Goal";
    return { id: play.id, kinds: ["score"], big: true, title, detail: goalDetail(text), team: scored, clock: hockeyClock(play) };
  }

  if (givesPowerPlay(play)) {
    const calls = [play, ...sameTime].filter(givesPowerPlay);
    if (calls.some((p) => p.index < play.index)) return undefined; // judged at the first one
    const by = (id: string) => calls.filter((p) => p.offense === id).length;
    const [away, home] = [teams.away, teams.home];
    if (!away || !home) return undefined;
    const short = by(away.id) - by(home.id);
    if (short === 0) return undefined; // matching penalties: still even
    const up = short > 0 ? home : away;
    const first = calls.find((p) => p.offense !== up.id) ?? play;
    return { id: play.id, kinds: ["powerplay"], big: false, title: `${up.short} power play`, detail: penaltyDetail(first.type, first.text), team: up, clock: hockeyClock(play) };
  }
  return undefined;
}

// ---------- basketball ----------

// Every basket would be far too many alerts, so basketball alerts on what changes a game: runs,
// the last two minutes of a close one, and the ends of quarters.
export const RUN_POINTS = 10; // unanswered points that make a run
const BLOWOUT_POINTS = 20; // no run alert for a team already this far ahead
const LATE_SECONDS = 120; // "the last two minutes"
const CLOSE_POINTS = 5; // a close game, then

// What a game has had so far, which a single play can't tell.
export type Hoops = { side: "away" | "home" | null; run: number; told: boolean; close: boolean };
export const newHoops = (): Hoops => ({ side: null, run: 0, told: false, close: false });

// ESPN's basketball clock counts down: "11:41", and "34.5" in the last minute.
const secondsLeft = (clock: string) => {
  const m = clock.match(/^(\d+):(\d\d)/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : Number(clock);
};
// The NBA plays four quarters, college two halves; after them, overtimes.
export const regulationOf = (l: Pick<League, "key">) => (l.key === "mens-college-basketball" ? 2 : 4);
const hoopsPeriod = (period: number, regulation: number) =>
  period > regulation
    ? period === regulation + 1
      ? "OT"
      : `${period - regulation}OT`
    : regulation === 2
      ? `${period === 1 ? "1st" : "2nd"} half`
      : ordinal(period);
const hoopsClock = (play: espn.Play, regulation: number) => `${play.clock} · ${hoopsPeriod(play.period, regulation)}`;

// "Jayson Tatum makes 26-foot three point jumper (Derrick White assists)" to
// "J.Tatum 26-ft 3-pointer, from White".
export function shotDetail(text: string): string {
  const m = text.match(/^(.+?) makes (.+?)(?: \((.+?) assists\))?$/);
  if (!m) return plain(text);
  const feet = m[2].match(/(\d+)-foot/)?.[1];
  const shot = /three point/i.test(m[2])
    ? `${feet ? `${feet}-ft ` : ""}3-pointer`
    : /free throw/i.test(m[2])
      ? "free throw"
      : /dunk/i.test(m[2])
        ? "dunk"
        : /layup|finger roll/i.test(m[2])
          ? "layup"
          : /hook/i.test(m[2])
            ? "hook shot"
            : /tip/i.test(m[2])
              ? "tip-in"
              : "jumper";
  return `${initial(m[1])} ${shot}${m[3] ? `, from ${lastName(m[3])}` : ""}`;
}

// What a basketball play is worth an alert for, if anything; `hoops` is updated as it goes.
// A play can be several things at once (a go-ahead three that makes it 10-0): the first of
// them that `moments` wants is the alert.
export function judgeBasketball(
  play: espn.Play,
  game: Pick<Game, "away" | "home">,
  teams: Teams,
  before: Before,
  hoops: Hoops,
  moments: AlertKind[] = ["lead", "run", "close", "quarter"],
  regulation = 4, // periods before overtime: 4 quarters, or 2 halves in college
): Omit<Alert, "session" | "style" | "seconds" | "away" | "home"> | undefined {
  const { type } = play;
  const matchup = `${game.away.abbr} at ${game.home.abbr}`;
  const found: Omit<Alert, "session" | "style" | "seconds" | "away" | "home">[] = [];
  if (/^End (?:of )?Game|^Game End/i.test(type)) {
    const title = play.period > regulation ? `Final in ${hoopsPeriod(play.period, regulation)}` : "Final";
    found.push({ id: play.id, kinds: ["quarter"], big: false, title, detail: matchup, clock: "" });
  } else if (/^End Period|^End of Period/i.test(type)) {
    const tied = play.away === play.home;
    // After regulation or an overtime, a decided game ends right after: the final says it.
    const half = regulation / 2;
    const title =
      play.period === half
        ? "Halftime"
        : play.period < regulation
          ? `End of the ${ordinal(play.period)}`
          : !tied
            ? ""
            : play.period === regulation
              ? "End of regulation"
              : `End of ${hoopsPeriod(play.period, regulation)}`;
    if (title) found.push({ id: play.id, kinds: ["quarter"], big: false, title, detail: matchup, clock: "" });
  }

  const late = play.period >= regulation && /^\d/.test(play.clock) && secondsLeft(play.clock) <= LATE_SECONDS && !/^End/i.test(type);
  const margin = play.away - play.home;
  const points = play.scoring ? play.away + play.home - before.away - before.home : 0;
  if (points > 0) {
    const side = play.away > before.away ? "away" : "home";
    const team = teams[side];
    if (hoops.side === side) hoops.run += points;
    else Object.assign(hoops, { side, run: points, told: false });
    const was = before.away - before.home;
    const one = regulation === 2; // college names are one school ("Texas takes"), NBA ones a team of players ("Celtics take")
    if (late && team) {
      if (margin !== 0 && Math.sign(margin) !== Math.sign(was))
        found.push({ id: play.id, kinds: ["lead"], big: true, title: `${team.short} ${one ? "takes" : "take"} the lead`, detail: shotDetail(play.text), team, clock: hoopsClock(play, regulation) });
      else if (margin === 0 && was !== 0)
        found.push({ id: play.id, kinds: ["lead"], big: false, title: `${team.short} ${one ? "ties" : "tie"} it`, detail: shotDetail(play.text), team, clock: hoopsClock(play, regulation) });
    }
    if (hoops.run >= RUN_POINTS && !hoops.told && team) {
      hoops.told = true;
      // Not in a blowout: a run that only makes a big lead bigger isn't news.
      const ahead = side === "away" ? margin : -margin;
      const an = /^(8|11|18)\b/.test(String(hoops.run)) ? "an" : "a";
      if (ahead <= BLOWOUT_POINTS)
        found.push({ id: play.id, kinds: ["run"], big: false, title: `${team.short} on ${an} ${hoops.run}-0 run`, detail: shotDetail(play.text), team, clock: hoopsClock(play, regulation) });
    }
  }
  // Once a game: the first time it is within 5 with 2 minutes left in regulation.
  if (late && play.period === regulation && !hoops.close && Math.abs(margin) <= CLOSE_POINTS) {
    hoops.close = true;
    const lead = margin > 0 ? teams.away : margin < 0 ? teams.home : undefined;
    const detail = `${lead ? `${lead.short} up ${Math.abs(margin)}` : "Tied"}, ${secondsLeft(play.clock) >= 60 ? `${play.clock} left` : "under a minute left"}`;
    found.push({ id: play.id, kinds: ["close"], big: false, title: "Close game", detail, team: lead, clock: hoopsClock(play, regulation) });
  }
  return found.find((f) => f.kinds.some((k) => moments.includes(k)));
}

// ---------- baseball ----------

// What a game has had so far: hits and runners on base by each team, and what was told.
export type Ballgame = { hits: Before; reached: Before; told: Set<string> };
export const newBallgame = (): Ballgame => ({ hits: { away: 0, home: 0 }, reached: { away: 0, home: 0 }, told: new Set() });

const HIT = /\b(singled|doubled|tripled|homered|hit an inside-the-park home run)\b/i;
const ON_BASE = /\b(walked|intentionally walked|hit by pitch|reached on|safe on)\b/i;
const NO_HIT_FROM = 7; // tell of a no-hitter after this many innings

const inning = (n: number) => `${n}${(n % 100 < 11 || n % 100 > 13) && ["th", "st", "nd", "rd"][n % 10] || "th"}`;
// ESPN's halves are "Top" and "Bottom", and the plays that end them "Mid" (after the top) and
// "End" (after the bottom).
const bottom = (p: espn.Play) => /^(Bot|End)/i.test(p.half);
const halfName = (p: espn.Play) => `${bottom(p) ? "Bot" : "Top"} ${inning(p.period)}`;
const batting = (p: espn.Play): "away" | "home" => (bottom(p) ? "home" : "away");

// "Williamson singled to right, Fortes scored, Simpson to second." to its first clause and the
// runners who scored: "Williamson singled to right, Fortes scored". At most 60 letters.
export function runDetail(text: string): string {
  const parts = text.replace(/\.$/, "").split(/,\s*/);
  const scored = parts.slice(1).filter((x) => /\bscored\b|\bhome\b/.test(x));
  const out = [parts[0].replace(/\s*\(\d+ feet\)/, ""), ...scored].join(", ");
  return out.length > 60 ? out.slice(0, 59).replace(/[ ,]+\S*$/, "") + "…" : out;
}

// What a baseball play is worth an alert for. `ball` keeps the hits and runners, so a
// no-hitter can be told; it is updated here, also for plays that don't alert.
export function judgeBaseball(
  play: espn.Play,
  game: Pick<Game, "away" | "home">,
  teams: Teams,
  before: Before,
  ball: Ballgame,
  moments: AlertKind[] = ["score", "homer", "lead", "quarter", "nohit"],
): Omit<Alert, "session" | "style" | "seconds" | "away" | "home"> | undefined {
  const matchup = `${game.away.abbr} at ${game.home.abbr}`;
  const found: Omit<Alert, "session" | "style" | "seconds" | "away" | "home">[] = [];
  const side = batting(play);
  if (/^Play Result$/i.test(play.type)) {
    if (HIT.test(play.text)) ball.hits[side]++;
    if (HIT.test(play.text) || ON_BASE.test(play.text)) ball.reached[side]++;
  }
  if (/^End Game|^Game End|^End of Game/i.test(play.type)) {
    found.push({ id: play.id, kinds: ["quarter"], big: false, title: play.period > 9 ? `Final in ${play.period}` : "Final", detail: matchup, clock: "" });
  }
  // Extra innings: the 9th is over with the score tied.
  if (/^End Inning$/i.test(play.type) && bottom(play) && play.period >= 9 && play.away === play.home && !ball.told.has(`extra${play.period}`)) {
    ball.told.add(`extra${play.period}`);
    if (play.period === 9) found.push({ id: play.id, kinds: ["quarter"], big: false, title: "Extra innings", detail: `Tied ${play.away}-${play.home}, ${matchup}`, clock: "" });
  }
  // A no-hitter (or perfect game) after the 7th and the 8th: when the batting team's half ends.
  if (/^End Inning$/i.test(play.type) && play.period >= NO_HIT_FROM && play.period <= 8 && ball.hits[side] === 0) {
    const pitching = side === "away" ? teams.home : teams.away;
    const perfect = ball.reached[side] === 0;
    const key = `nohit${side}${play.period}`;
    if (pitching && !ball.told.has(key)) {
      ball.told.add(key);
      found.push({
        id: play.id,
        kinds: ["nohit"],
        big: true,
        title: `${perfect ? "Perfect game" : "No-hitter"} through ${play.period}`,
        detail: `${pitching.short} ${perfect ? "haven't allowed a runner" : "haven't allowed a hit"}, ${matchup}`,
        team: pitching,
        clock: `${bottom(play) ? "End" : "Mid"} ${inning(play.period)}`,
      });
    }
  }
  const runs = scores(play) ? play.away + play.home - before.away - before.home : 0;
  if (runs > 0) {
    const team = play.away > before.away ? teams.away : teams.home;
    const scorer: "away" | "home" = play.away > before.away ? "away" : "home";
    const other = scorer === "away" ? "home" : "away";
    const [was, now] = [before[scorer] - before[other], play[scorer] - play[other]];
    const homer = /\bhomered\b|home run/i.test(play.text);
    const kinds: AlertKind[] = ["score"];
    if (homer) kinds.push("homer");
    let title = homer ? (runs === 4 ? "Grand slam" : runs === 1 ? "Solo homer" : `${runs}-run homer`) : runs === 1 ? "Run scores" : `${runs} runs score`;
    let big = homer;
    if (team && was <= 0 && now > 0) {
      kinds.push("lead");
      title = homer ? `${title}, ${team.short} lead` : `${team.short} take the lead`;
      big = true;
    } else if (team && was < 0 && now === 0) {
      kinds.push("lead");
      title = homer ? `${title} ties it` : `${team.short} tie it`;
    }
    found.push({ id: play.id, kinds, big, title, detail: runDetail(play.text), team, clock: halfName(play) });
  }
  return found.find((f) => f.kinds.some((k) => moments.includes(k)));
}

// ---------- watching the games ----------

type Watch = { count: number; seen: Set<string>; away: number; home: number; ended: boolean; hoops: Hoops; ball: Ballgame };

export class Alerts {
  private running = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loopId = 0;
  private teams: Team[] = [];
  private teamsAt = 0;
  private watches = new Map<string, Watch>(); // by game id

  constructor(
    private league: League,
    private favorites: () => string[],
    private games: () => AlertGames, // which games of this league
    private moments: () => AlertKind[], // which moments of them
    private settings: () => Settings,
    private session: () => number,
    private liveMs: () => number,
  ) {}

  start() {
    this.running = true;
    this.restart();
  }

  stop() {
    this.running = false;
    this.loopId++;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // Settings changed: start over with them.
  restart() {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    const id = ++this.loopId;
    void this.loop(id);
  }

  private async loop(id: number) {
    let next = IDLE_MAX_MS;
    try {
      next = await this.poll(id);
    } catch (err) {
      console.error("[Sports Desk] alerts: couldn't check the games:", err);
      next = SOON_MS;
    }
    if (this.running && id === this.loopId) this.timer = setTimeout(() => this.loop(id), next);
  }

  // Returns how long to wait before the next check.
  private async poll(id: number): Promise<number> {
    const s = this.settings();
    const which = this.games();
    if (which === "off" || !this.moments().length) {
      this.watches.clear(); // turned on again later, they start fresh
      return IDLE_MAX_MS;
    }
    if (!this.teams.length || Date.now() - this.teamsAt > TEAMS_EVERY_MS) {
      this.teams = (await espn.teams(this.league)).teams;
      this.teamsAt = Date.now();
    }
    const sb = await espn.scoreboard(this.league);
    if (id !== this.loopId) return IDLE_MAX_MS;
    const mine = this.favorites();
    const wanted = sb.games.filter(
      (g) =>
        (which === "all" || mine.includes(g.away.abbr) || mine.includes(g.home.abbr) || (which === "top25" && !!(g.away.rank || g.home.rank))) &&
        (g.state === "in" || (g.state === "post" && this.watches.has(g.id) && !this.watches.get(g.id)!.ended)),
    );
    for (const id of [...this.watches.keys()]) if (!wanted.some((g) => g.id === id)) this.watches.delete(id);
    for (const g of wanted) {
      try {
        await this.check(g, s);
      } catch (err) {
        console.error(`[Sports Desk] alerts: ${g.away.abbr} @ ${g.home.abbr} failed:`, err);
      }
      if (id !== this.loopId) return IDLE_MAX_MS;
    }
    if (sb.games.some((g) => g.state === "in")) return this.liveMs();
    const now = Date.now();
    return sb.starts.some((t) => t - now < 15 * 60_000 && t - now > -60 * 60_000) ? SOON_MS : IDLE_MAX_MS;
  }

  private async check(g: Game, s: Settings) {
    const w = this.watches.get(g.id);
    if (!w) {
      // First sight: everything so far is old news.
      // The score so far is the newest play's: the scoreboard can be a poll behind it.
      const { count, plays } = await espn.plays(this.league, g.id, null);
      const newest = plays.sort((a, b) => a.index - b.index)[plays.length - 1];
      const score = newest ? { away: newest.away, home: newest.home } : { away: Number(g.away.score) || 0, home: Number(g.home.score) || 0 };
      // Basketball: a run under way, or a close finish already told, carries on from here.
      const hoops = newHoops();
      // Baseball: the hits so far, for a no-hitter, so all the plays from the start.
      const ball = newBallgame();
      if (this.league.sport === "baseball") {
        const all = await espn.plays(this.league, g.id, 0);
        let was = { away: 0, home: 0 };
        for (const p of all.plays.sort((a, b) => a.index - b.index)) {
          judgeBaseball(p, g, { away: undefined, home: undefined, byId: () => undefined }, was, ball, []);
          if (scores(p)) was = { away: p.away, home: p.home };
        }
      }
      if (this.league.sport === "basketball") {
        const no = { away: undefined, home: undefined, byId: () => undefined };
        let was = { away: 0, home: 0 };
        for (const p of plays) {
          judgeBasketball(p, g, no, was, hoops, undefined, regulationOf(this.league));
          if (scores(p)) was = { away: p.away, home: p.home };
        }
      }
      this.watches.set(g.id, { count, seen: new Set(plays.map((p) => p.id)), ...score, ended: g.state === "post", hoops, ball });
      return;
    }
    // A few plays back too: ESPN sometimes slots a play in late, just before the newest ones.
    const { count, plays } = await espn.plays(this.league, g.id, Math.max(0, w.count - 3));
    w.count = count; // also when plays were taken away, after a review
    const byAbbr = (abbr: string) => this.teams.find((t) => t.abbr === abbr);
    const teams = { away: byAbbr(g.away.abbr), home: byAbbr(g.home.abbr), byId: (id: string) => this.teams.find((t) => t.id === id) };
    const fresh = plays.sort((a, b) => a.index - b.index).filter((p) => !w.seen.has(p.id));
    const moments = this.moments();
    const hockey = this.league.sport === "hockey";
    let wait: number | undefined; // the first penalty held back for the next poll
    const side = (abbr: string, score: number): AlertSide => ({ abbr, score: String(score), team: byAbbr(abbr) });
    const send = (found: Omit<Alert, "session" | "style" | "seconds" | "away" | "home">) => {
      if (!found.kinds.some((k) => moments.includes(k))) return;
      const alert: Alert = {
        ...found,
        session: this.session(),
        away: side(g.away.abbr, w.away),
        home: side(g.home.abbr, w.home),
        style: s.alertStyle,
        seconds: Number(s.alertSeconds) || 8,
      };
      console.log(`[Sports Desk] alert: ${alert.title}, ${g.away.abbr} @ ${g.home.abbr}`);
      DeskThing.send({ type: MSG.ALERT, payload: alert } as any);
    };
    for (const p of fresh) {
      // Hockey: penalties called at one stoppage come one by one. Until a play after the
      // stoppage is in, more may follow, so they wait for the next poll, unseen.
      if (hockey && p.penalty && !fresh.some((q) => q.index > p.index && (q.period !== p.period || q.clock !== p.clock))) {
        wait ??= p.index;
        continue;
      }
      w.seen.add(p.id);
      const before = { away: w.away, home: w.home };
      if (scores(p) && !(hockey && inShootout(p))) [w.away, w.home] = [p.away, p.home];
      if (/^End (?:of )?Game|^Game End/i.test(p.type)) w.ended = true;
      if (hockey && inShootout(p) && /^End of Game|^Game End/i.test(p.type)) ({ away: w.away, home: w.home } = shootoutFinal(p, before));
      const found = hockey
        ? judgeHockey(p, g, teams, before, fresh.filter((q) => q !== p && q.period === p.period && q.clock === p.clock))
        : this.league.sport === "basketball"
          ? judgeBasketball(p, g, teams, before, w.hoops, moments, regulationOf(this.league))
          : this.league.sport === "baseball"
            ? judgeBaseball(p, g, teams, before, w.ball, moments)
            : judge(p, g, teams, before);
      if (found) send(found);
    }
    if (wait !== undefined) w.count = Math.min(w.count, wait); // read again from there next time
    if (g.state === "post" && !w.ended) {
      // Over, by the scoreboard, but ESPN left the game's last plays out: the final from there.
      w.ended = true;
      [w.away, w.home] = [Number(g.away.score) || w.away, Number(g.home.score) || w.home];
      send({ id: `${g.id}-final`, kinds: ["quarter"], big: false, title: "Final", detail: `${g.away.abbr} at ${g.home.abbr}`, clock: "" });
    }
  }
}
