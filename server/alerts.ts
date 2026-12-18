// NFL and college football alerts: a score, a turnover, a fumble or the end of a quarter, sent
// to the Car Thing as it happens. One of these per league keeps its own watch on the live games,
// apart from the feeds, so alerts come whatever league or screen is open. ESPN writes college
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
const initial = (name: string) => name.trim().replace(/^([A-Z])[a-z]*\.?\s+(?=[A-Z][a-z])/, "$1.");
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

// ---------- watching the games ----------

type Watch = { count: number; seen: Set<string>; away: number; home: number; ended: boolean };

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
    if (which === "off" || !s.alertMoments.length) {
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
      this.watches.set(g.id, { count, seen: new Set(plays.map((p) => p.id)), ...score, ended: g.state === "post" });
      return;
    }
    // A few plays back too: ESPN sometimes slots a play in late, just before the newest ones.
    const { count, plays } = await espn.plays(this.league, g.id, Math.max(0, w.count - 3));
    w.count = count; // also when plays were taken away, after a review
    const byAbbr = (abbr: string) => this.teams.find((t) => t.abbr === abbr);
    const teams = { away: byAbbr(g.away.abbr), home: byAbbr(g.home.abbr), byId: (id: string) => this.teams.find((t) => t.id === id) };
    for (const p of plays.sort((a, b) => a.index - b.index)) {
      if (w.seen.has(p.id)) continue;
      w.seen.add(p.id);
      const before = { away: w.away, home: w.home };
      if (scores(p)) [w.away, w.home] = [p.away, p.home];
      if (/^End of Game/i.test(p.type)) w.ended = true;
      const found = judge(p, g, teams, before);
      if (!found || !found.kinds.some((k) => s.alertMoments.includes(k))) continue;
      const side = (abbr: string, score: number): AlertSide => ({ abbr, score: String(score), team: byAbbr(abbr) });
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
    }
    if (g.state === "post") w.ended = true; // no "End of Game" play came: stop looking anyway
  }
}
