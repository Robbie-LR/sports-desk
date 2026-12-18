// Reads one league's data from ESPN's public site API and trims it to the shapes in
// shared/types.ts. The API is free and keyless but UNOFFICIAL and undocumented, so
// everything that knows its formats lives in this file, schedule.ts and leagues/.
import type { DivisionOdds, Game, GameState, LeaderList, Diamond, HoopsLine, Odds, OddsEntry, OddsList, PowerPlay, SeasonOdds, SideStat, Chances, Race, RankRow, StandingGroup, StandingRow, Standings, StatLine, Team, TeamGroup } from "../shared/types";
import type { League, LeaderDef, StatDef, TopPlayer } from "./league";
import type { When } from "./schedule";
import { gameTime, powerPlayAt } from "./powerplay";
import { hoopsAt, hoopsNow, rulesOf } from "./hoops";

const site = (l: League) => `https://site.api.espn.com/apis/site/v2/sports/${l.sport}/${l.key}`;
const core = (l: League) => `https://sports.core.api.espn.com/v2/sports/${l.sport}/leagues/${l.key}`;

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { "User-Agent": "Sports-Desk-DeskThing-App" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// ESPN's logos are 500x500, about 1 MB each once decoded. The Car Thing has so little
// memory that 32 of them get the app's page killed, so ask ESPN to resize them.
// 200px covers the largest size shown.
const smallLogo = (href: string) =>
  href.replace(/^https:\/\/a\.espncdn\.com(\/.+\.png)$/, "https://a.espncdn.com/combiner/i?img=$1&w=200&h=200");

export const leagueLogo = (l: League) => smallLogo(`https://a.espncdn.com${l.logo ?? `/i/teamlogos/leagues/500-dark/${l.key}.png`}`);

const renamed = (l: League, abbr: string | undefined) => (abbr && l.rename?.[abbr]) ?? abbr ?? "";

const toTeam = (l: League, t: any): Team => ({
  id: String(t.id),
  abbr: renamed(l, t.abbreviation),
  name: t.displayName,
  short: t.shortDisplayName ?? t.name,
  color: t.color ?? "444444",
  alt: t.alternateColor ?? "",
  // The team list has several logos, the scoreboard one or two.
  logo: smallLogo(t.logos?.find((x: any) => x.rel?.includes("dark"))?.href ?? t.logos?.[0]?.href ?? t.logoDark ?? t.logo ?? ""),
});

const standings = (l: League, season?: number) =>
  getJson(`https://site.api.espn.com/apis/v2/sports/${l.sport}/${l.key}/standings?level=3${season ? `&season=${season}` : ""}`);

export async function teams(l: League): Promise<{ teams: Team[]; groups: TeamGroup[] }> {
  const [data, table] = await Promise.all([
    getJson(`${site(l)}/teams${l.group ? "?limit=1000" : ""}`),
    l.group ? standings(l) : undefined,
  ]);
  const all: Team[] = (data?.sports?.[0]?.leagues?.[0]?.teams ?? [])
    .map(({ team }: any) => toTeam(l, team))
    .sort((a: Team, b: Team) => a.abbr.localeCompare(b.abbr));
  if (!l.group) return { teams: all, groups: [] };

  // ESPN's list has every college, so keep the ones in the standings, which are by conference.
  const idsIn = (node: any): string[] => [
    ...(node.standings?.entries ?? []).map((e: any) => String(e.team?.id)),
    ...(node.children ?? []).flatMap(idsIn), // a conference's divisions
  ];
  // Go by number: smaller colleges can have the same abbreviation as one of these.
  const grouped = new Set(idsIn(table ?? {}));
  const groups: TeamGroup[] = (table?.children ?? [])
    .map((c: any) => {
      const ids = new Set(idsIn(c)), id = String(c.id), onWhite = l.group!.darkLogos.includes(id);
      return {
        name: String(c.shortName ?? c.name).replace("FBS Indep.", "Independents"),
        logo: conferenceLogo(l, id, onWhite),
        onWhite,
        // Shown with their names, so sorted by name.
        teams: all
          .filter((t) => ids.has(t.id))
          .sort((a, b) => a.short.localeCompare(b.short))
          .map((t) => t.abbr),
      };
    })
    .filter((g: TeamGroup) => g.teams.length)
    .sort((a: TeamGroup, b: TeamGroup) => a.name.localeCompare(b.name));
  return { teams: all.filter((t) => grouped.has(t.id)), groups };
}

// Football's conferences have files with their number. There the Sun Belt only has the version
// for light backgrounds, which shows well on black too.
const conferenceLogo = (l: League, id: string, onWhite: boolean) => {
  const { logos } = l.group!;
  const file = logos ? logos[id] : `${onWhite || id === "37" ? "500" : "500-dark"}/${id}`;
  return file ? smallLogo(`https://a.espncdn.com/i/teamlogos/ncaa_conf/${file}.png`) : "";
};

// ---------- games ----------

// Without a time, ESPN gives midnight in the East. That is still the day before in the West.
const localStart = (date: string | undefined, timeKnown: boolean) => {
  const d = new Date(date ?? "");
  return timeKnown || isNaN(d.getTime()) ? d : new Date(d.toLocaleString("en-US", { timeZone: "America/New_York" }));
};

// Start of a game in this PC's time zone. The Car Thing can't do this itself: its clock is
// set to UTC and its browser can't format times.
function startText(l: League, date: string | undefined, timeKnown: boolean): Pick<Game, "start" | "day" | "time" | "when"> {
  const d = localStart(date, timeKnown);
  if (isNaN(d.getTime())) return { start: 0, day: "", time: "TBD", when: "TBD" };
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  const time = timeKnown ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "TBD";
  return { start: d.getTime(), day: `${weekday} ${d.getMonth() + 1}/${d.getDate()}`, time, when: `${l.schedule.day(d) || weekday} ${time}` };
}

// Very short status for the narrow scores column: "F", "3rd", "Half", "Top 5", "Sat" or "7:30".
function briefStatus(state: GameState, detail: string, day: string, time: string): string {
  if (state === "pre") return (day || time).split(" ")[0];
  if (/delay/i.test(detail)) return "Delay";
  if (/suspended/i.test(detail)) return "Susp.";
  const inning = detail.match(/^(Top|Mid|Bot|End) \w*?(\d+)/);
  if (inning) return `${inning[1]} ${inning[2]}`;
  if (state === "in") return detail.replace("Halftime", "Half").replace("Shootout", "SO").split(" ").pop() ?? "";
  if (/postponed/i.test(detail)) return "PPD";
  if (/cancel/i.test(detail)) return "Canc.";
  return /OT|SO|\/\d/.test(detail) ? detail.replace("Final", "F") : "F";
}

const moneyline = (v: unknown) => {
  const n = Number(v);
  return v == null || v === "" || !isFinite(n) ? "" : n > 0 ? `+${n}` : String(n);
};

// "BUF -2.5", with the abbreviation we use for that team.
const lineText = (l: League, details: string) => details.replace(/^\S+/, (abbr) => renamed(l, abbr));

// The channel: the national one, or in leagues with `localTv` the home team's local one, else
// the visitors'. Streaming services are left out: in the NBA every team has its own.
function channel(l: League, comp: any): string {
  const national = String(comp.broadcast ?? "");
  if (national || !l.localTv) return l.tv?.(national) ?? national;
  const local = (comp.geoBroadcasts ?? []).filter((b: any) => b.type?.shortName === "TV" && b.media?.shortName);
  const name = String((local.find((b: any) => b.market?.type === "Home") ?? local[0])?.media?.shortName ?? "");
  // "Arizona's Family 3TV", "Spectrum Sports Net", "KFAA-TV"
  return name.replace(/^Arizona's Family /, "").replace(/ Sports Net$/, " SN").replace(/-TV$/, "");
}

// The order to list games in: live, upcoming, final. With rankings the best teams come first.
// In a period that goes on for weeks it's by date, and yesterday's results come before the
// upcoming games.
const RECENT_MS = 24 * 3_600_000;
type Timed = { game: Game; at: number };
function inOrder(list: Timed[], long: boolean | undefined): Timed[] {
  const place = ({ game, at }: Timed) =>
    game.state === "in" ? 0 : game.state === "pre" ? 2 : long && Date.now() - at < RECENT_MS ? 1 : 3;
  const rank = ({ game }: Timed) => Math.min(game.away.rank ?? 99, game.home.rank ?? 99);
  return [...list].sort(
    (a, b) => place(a) - place(b) || (long ? (a.game.state === "post" ? b.at - a.at : a.at - b.at) : rank(a) - rank(b)),
  );
}

// Which game to show for each team that has more than one in the period: one being played, the
// last one for two days, then the next one. One that was called off only if there is no other.
const calledOff = ({ game }: Timed) => /postponed|cancel/i.test(game.detail);
const KEEP_RESULT_MS = 48 * 3_600_000;
function pickRepeats(list: Timed[]): Record<string, string> {
  const byTeam = new Map<string, Timed[]>();
  for (const x of [...list].sort((a, b) => a.at - b.at)) {
    for (const { abbr } of [x.game.away, x.game.home]) byTeam.set(abbr, [...(byTeam.get(abbr) ?? []), x]);
  }
  const out: Record<string, string> = {};
  for (const [abbr, mine] of byTeam) {
    if (mine.length < 2) continue;
    const done = mine.filter((x) => x.game.state === "post" && !calledOff(x));
    const last = done[done.length - 1];
    const now = mine.find((x) => x.game.state === "in");
    const next = mine.find((x) => x.game.state === "pre");
    const show = now ?? (last && (!next || Date.now() - last.at < KEEP_RESULT_MS) ? last : next) ?? mine[0];
    if (show) out[abbr] = show.game.id;
  }
  return out;
}

// The first days of the season to come, once ESPN has its schedule: without a date it already
// shows that one.
async function nextSeason(l: League): Promise<{ season: number; later: string[] } | undefined> {
  try {
    const data = await getJson(`${site(l)}/scoreboard`);
    const when = l.schedule.read(data, data?.day?.date);
    return when.over || !when.current ? undefined : { season: data.leagues[0].season.year, later: [when.current, ...when.later] };
  } catch (err) {
    console.error(`[Sports Desk] ${l.name}: next season failed:`, err);
    return undefined;
  }
}

export type Scoreboard = When & {
  season: number;
  games: Game[];
  repeats: Record<string, string>;
  byes: string[];
  starts: number[];
  opponents: Team[]; // every team in these games, as some may not be in the league's own list
};

// The games of the current week or day, or those of the period with this key.
export async function scoreboard(l: League, key?: string): Promise<Scoreboard> {
  // College has up to 180 games in a day. Unless asked for them all, ESPN only gives a few.
  const everyGame = l.group ? `&groups=${l.group.id}&limit=400` : "";
  const load = (k?: string) => getJson(`${site(l)}/scoreboard${`${l.schedule.query(k)}${everyGame}`.replace(/^&/, "?")}`);
  let data = await load(key);
  let when = l.schedule.read(data, key);
  if (when.instead) {
    data = await load(when.instead);
    when = { ...l.schedule.read(data, when.instead), current: when.current };
  }
  let season = data?.season?.year ?? data?.leagues?.[0]?.season?.year;
  // Between seasons, go on with the next one: for the teams' next games and the season odds.
  if (when.over) {
    const next = await nextSeason(l);
    if (next) ({ season, later: when.later } = next);
  }

  const starts: number[] = [];
  const opponents = new Map<string, Team>();
  const list: Timed[] = (data?.events ?? []).map((ev: any): Timed => {
    const comp = ev.competitions?.[0] ?? {};
    const side = (homeAway: string) => {
      const c = (comp.competitors ?? []).find((x: any) => x.homeAway === homeAway) ?? {};
      const abbr = renamed(l, c.team?.abbreviation) || "?";
      if (Number(c.team?.id) > 0 && !opponents.has(abbr)) opponents.set(abbr, toTeam(l, c.team)); // "TBD" has -1 or -2
      const rank = l.polls && c.curatedRank?.current;
      // Hockey's starting goalie, "Expected" or "Confirmed". The game page doesn't have him.
      const goalie = (c.probables ?? []).find((p: any) => p.name === "probableStartingGoalie");
      const starter = String(goalie?.playerId ?? goalie?.athlete?.id ?? "");
      return {
        abbr,
        ...(rank >= 1 && rank <= 25 ? { rank } : undefined),
        score: c.score ?? "",
        record: c.records?.[0]?.summary ?? "",
        ...(starter ? { starter: { id: starter, confirmed: /confirmed/i.test(goalie.status?.type ?? goalie.status?.name ?? "") } } : undefined),
      };
    };
    // Football: the team with the ball, by its number. Missing between plays such as at halftime.
    const ball = String(comp.situation?.possession ?? "");
    const holder = ball && (comp.competitors ?? []).find((x: any) => String(x.team?.id ?? x.id) === ball)?.homeAway;
    const state = (ev.status?.type?.state ?? "pre") as GameState;
    const timeKnown = comp.timeValid !== false;
    if (state === "pre" && ev.date) starts.push(Date.parse(ev.date));
    const detail = ev.status?.type?.shortDetail ?? "";
    const start = startText(l, ev.date, timeKnown);
    const headline = String(comp.notes?.[0]?.headline ?? "");

    // Only upcoming games: once a game starts, odds here would be live ones.
    const line = state === "pre" ? comp.odds?.find((o: any) => o?.details) : undefined;
    const odds: Odds | undefined = line && {
      line: lineText(l, line.details),
      total: line.overUnder != null ? String(line.overUnder) : "",
      awayMl: moneyline(line.moneyline?.away?.close?.odds),
      homeMl: moneyline(line.moneyline?.home?.close?.odds),
    };
    // Football, during play: the down and the ball's spot apart, to show each on its own.
    const s = comp.situation;
    const downText = state === "in" && l.sport === "football" && holder ? String(s?.shortDownDistanceText ?? "") : "";
    const down = downText ? { text: downText, spot: String(s?.possessionText ?? ""), redZone: s?.isRedZone === true } : undefined;
    // NFL, live: ESPN's win chances after the latest play.
    const p = s?.lastPlay?.probability;
    // In percent with one decimal, so the screen can tell 99.5% from a sure thing.
    const pct = (n: unknown) => (typeof n === "number" && isFinite(n) ? Math.round(n * 1000) / 10 : NaN);
    const win = state === "in" && l.key === "nfl" && p ? { away: pct(p.awayWinPercentage), home: pct(p.homeWinPercentage) } : undefined;
    // Baseball, during an at-bat (not between half-innings).
    const diamond = state === "in" && l.sport === "baseball" && s && !/^(Mid|End)/.test(detail) ? diamondOf(s) : undefined;
    const game: Game = {
      id: String(ev.id),
      state,
      detail,
      brief: briefStatus(state, detail, l.schedule.day(localStart(ev.date, timeKnown)), start.time),
      ...start,
      note: headline && (l.note?.(headline) ?? ""),
      home: side("home"),
      away: side("away"),
      situation: state === "in" && comp.situation ? l.situation?.(comp.situation, detail) ?? "" : "",
      ...(state === "in" && l.sport === "football" && (holder === "home" || holder === "away") ? { possession: holder } : undefined),
      ...(down ? { down } : undefined),
      ...(diamond ? { diamond } : undefined),
      ...(win && !isNaN(win.away) && !isNaN(win.home) ? { win } : undefined),
      tv: channel(l, comp),
      stats: [],
      odds,
    };
    return { game, at: Date.parse(ev.date) || 0 };
  });
  const byes = (data?.week?.teamsOnBye ?? []).map((t: any) => renamed(l, t.abbreviation)).filter(Boolean);
  return {
    ...when,
    season,
    games: inOrder(list, when.long).map((x) => x.game),
    repeats: pickRepeats(list),
    byes,
    starts,
    opponents: [...opponents.values()],
  };
}

// ESPN's baseball situation as the diamond. Nothing if it doesn't have the outs.
function diamondOf(s: any): Diamond | undefined {
  const n = (x: unknown) => (typeof x === "number" && x >= 0 ? x : Number(x) >= 0 ? Number(x) : NaN);
  const outs = n(s.outs);
  if (!(outs < 3)) return undefined;
  const who = (p: any) => String(p?.athlete?.shortName ?? p?.athlete?.displayName ?? "");
  return {
    bases: [!!s.onFirst, !!s.onSecond, !!s.onThird],
    balls: Math.min(3, n(s.balls) || 0),
    strikes: Math.min(2, n(s.strikes) || 0),
    outs,
    batter: who(s.batter),
    pitcher: who(s.pitcher),
  };
}

// The last line before the start, for a game that has started or finished. ESPN lists
// in-game odds as a separate "Live Odds" provider, which is skipped.
export async function closingOdds(l: League, gameId: string): Promise<Odds | undefined> {
  const data = await getJson(`${core(l)}/events/${gameId}/competitions/${gameId}/odds`);
  const o = (data?.items ?? []).find((i: any) => i.details && !/live/i.test(i.provider?.name ?? ""));
  if (!o) return undefined;
  return {
    line: lineText(l, o.details),
    total: o.overUnder != null ? String(o.overUnder) : "",
    awayMl: moneyline(o.awayTeamOdds?.moneyLine),
    homeMl: moneyline(o.homeTeamOdds?.moneyLine),
  };
}

// ---------- plays, for alerts ----------

export type Play = {
  id: string;
  index: number; // its place in the game's list, from 0
  type: string; // ESPN's kind of play, e.g. "Passing Touchdown", "Fumble Recovery (Opponent)", "End Period"
  text: string; // e.g. "B.Purdy pass short right to C.McCaffrey for 50 yards, TOUCHDOWN. ..."
  offense: string; // the id of the team that had the ball at the snap (the kicking team on a kick)
  period: number;
  clock: string; // e.g. "10:36"
  away: number; // the score after it
  home: number;
  scoring: boolean;
  penalty: boolean; // hockey: a penalty call
  strength: string; // hockey: "Even Strength", "Power Play", "Shorthanded"
  half: string; // baseball: "Top" or "Bottom"
};

const PLAYS_PER_PAGE = 25;

// A game's plays from number `from` on, from ESPN's paged list: one small request for how many
// there are, then only the pages with new ones. With `from` null, just the count and the last
// few plays (to know which are old). The game summary has them all too, but is 600 KB.
export async function plays(l: League, gameId: string, from: number | null): Promise<{ count: number; plays: Play[] }> {
  const url = `${core(l)}/events/${gameId}/competitions/${gameId}/plays`;
  const count = Number((await getJson(`${url}?limit=1`))?.count) || 0;
  const start = Math.max(0, from === null ? count - 10 : Math.min(from, count));
  if (start >= count) return { count, plays: [] };
  const pages: number[] = [];
  for (let p = Math.floor(start / PLAYS_PER_PAGE) + 1; p <= Math.ceil(count / PLAYS_PER_PAGE); p++) pages.push(p);
  const out: Play[] = [];
  for (const page of pages) {
    const data = await getJson(`${url}?limit=${PLAYS_PER_PAGE}&page=${page}`);
    (data?.items ?? []).forEach((p: any, i: number) => {
      const index = (page - 1) * PLAYS_PER_PAGE + i;
      if (index < start) return;
      out.push({
        id: String(p.id),
        index,
        type: String(p.type?.text ?? ""),
        text: String(p.text ?? "").trim(),
        offense: idIn(p.start?.team?.$ref ?? p.team?.$ref, "teams"),
        period: Number(p.period?.number) || 0,
        clock: String(p.clock?.displayValue ?? ""),
        away: Number(p.awayScore) || 0,
        home: Number(p.homeScore) || 0,
        scoring: !!p.scoringPlay,
        penalty: !!p.isPenalty,
        strength: String(p.strength?.text ?? ""),
        half: String(p.period?.type ?? ""),
      });
    });
  }
  return { count, plays: out };
}

// ESPN's team stats by name. In groups they also get the group's name, as baseball has "hits" in
// both "batting.hits" and "pitching.hits".
const byName = (stats: any[] | undefined) =>
  new Map<string, string>(
    (stats ?? [])
      .flatMap((s: any) => (s.stats ? s.stats.flatMap((x: any) => [x, { ...x, name: `${s.name}.${x.name}` }]) : [s]))
      .map((s: any) => [s.name, String(s.displayValue ?? "")]),
  );

type SeasonPart = { year: number; type: number }; // 2 = regular season
async function seasonTotals(l: League, teamId: string): Promise<{ totals: Map<string, string>; from: SeasonPart }> {
  // Without a type it can be the playoffs alone: a few games. Before opening day there may be
  // nothing else.
  const url = `${site(l)}/teams/${teamId}/statistics`;
  const data = await getJson(`${url}?seasontype=2`).catch(() => getJson(url));
  return { totals: byName(data?.results?.stats?.categories), from: data?.requestedSeason };
}

// A team's top players of the season, in the form ESPN's game page has them.
async function seasonLeaders(l: League, teamId: string, { year, type }: SeasonPart): Promise<any[]> {
  const wanted = l.stats.flatMap((s) => [s.season.leader, s.noStarters?.leader]);
  const data = await getJson(`${core(l)}/seasons/${year}/types/${type}/teams/${teamId}/leaders?limit=1`);
  const tops = (data?.categories ?? [])
    .filter((c: any) => wanted.includes(c.name) && c.leaders?.length)
    .map((c: any) => ({ name: c.name, id: idIn(c.leaders[0].athlete?.$ref, "athletes"), value: c.leaders[0].value }));
  await loadPlayers(l, year, tops.map((t: any) => t.id));
  return tops.map((t: any) => ({
    name: t.name,
    leaders: [{ displayValue: String(t.value), athlete: { shortName: players.get(playerKey(l, year, t.id))?.name } }],
  }));
}

// Both teams' numbers with each team's top player: from the game itself, or for the season
// so far if it hasn't started.
export async function matchup(l: League, game: Game): Promise<{ stats: StatLine[]; powerPlay?: PowerPlay; hoops?: HoopsLine }> {
  const data = await getJson(`${site(l)}/summary?event=${game.id}`);
  return { stats: await matchupStats(l, game, data), powerPlay: livePowerPlay(l, game, data), hoops: liveHoops(l, game, data) };
}

// The teams' ESPN numbers, from the summary.
const summaryIds = (data: any) => {
  const competitors: any[] = data?.header?.competitions?.[0]?.competitors ?? [];
  const id = (homeAway: string) => String(competitors.find((c) => c.homeAway === homeAway)?.team?.id ?? "");
  return { away: id("away"), home: id("home") };
};

// Basketball, live: fouls, bonus and timeouts, from the plays in the summary.
function liveHoops(l: League, game: Game, data: any): HoopsLine | undefined {
  const rules = rulesOf(l.key);
  if (!rules || game.state !== "in") return undefined;
  const ids = summaryIds(data);
  const now = hoopsNow(game.detail, rules.halves);
  if (!ids.away || !ids.home || !now) return undefined;
  return hoopsAt(data?.plays ?? [], ids, now, rules);
}

// Hockey, live: the power play, from the penalties in the summary.
function livePowerPlay(l: League, game: Game, data: any): PowerPlay | undefined {
  if (l.sport !== "hockey" || game.state !== "in") return undefined;
  const ids = summaryIds(data);
  const playoffs = data?.header?.season?.type === 3;
  const now = gameTime(game.detail, playoffs);
  if (!ids.away || !ids.home || now === undefined) return undefined;
  return powerPlayAt(data?.plays ?? [], ids, now, playoffs);
}

async function matchupStats(l: League, game: Game, data: any): Promise<StatLine[]> {
  const of = (list: any[] | undefined, abbr: string) => (list ?? []).find((x) => renamed(l, x.team?.abbreviation) === abbr);
  const before = game.state === "pre";

  // Hockey's goalies, with the one ESPN expects to start first and marked, or baseball's
  // starting pitcher.
  const startersOf = (homeAway: "home" | "away"): any[] => {
    const list: any[] =
      data?.goalies?.[`${homeAway}Team`]?.athletes ??
      data?.header?.competitions?.[0]?.competitors?.find((c: any) => c.homeAway === homeAway)?.probables ??
      [];
    const pick = game[homeAway].starter;
    const i = pick ? list.findIndex((a) => String(a.id ?? a.athlete?.id) === pick.id) : -1;
    return i < 0 ? list : [{ ...list[i], starting: pick!.confirmed ? "Confirmed" : "Expected" }, ...list.filter((_, j) => j !== i)];
  };
  const named = startersOf("home").length + startersOf("away").length > 0;
  const seasonOf = (s: StatDef) => (!named && s.noStarters) || s.season;

  const side = async (homeAway: "home" | "away"): Promise<SideStat[]> => {
    const { abbr } = game[homeAway];
    const box = of(data?.boxscore?.teams, abbr);
    const known = Number(box?.team?.id) > 0; // a playoff opponent can still be "TBD", with a negative number
    const season = before && l.seasonStats === "team" && known ? await seasonTotals(l, box.team.id) : undefined;
    const totals = season?.totals ?? (before && l.seasonStats === "team" ? new Map<string, string>() : byName(box?.statistics));
    const players: any[] = of(data?.boxscore?.players, abbr)?.statistics ?? [];
    const leaders: any[] =
      before && l.seasonLeaders
        ? season?.from ? await seasonLeaders(l, box.team.id, season.from).catch(() => []) : [] // none before anyone has played
        : of(data?.leaders, abbr)?.leaders ?? [];
    const starters = startersOf(homeAway);
    const none: TopPlayer = { player: "", text: "", long: "" };

    const topPlayer = (s: StatDef): TopPlayer => {
      const find = before ? seasonOf(s).top?.(starters) : s.top?.(players);
      if (find) return find;
      const top = leaders.find((x) => x.name === (before ? seasonOf(s).leader : s.leader))?.leaders?.[0];
      const value = String(top?.displayValue ?? "");
      const numbers = new Map<string, string>((top?.statistics ?? []).map((x: any) => [x.abbreviation, String(x.displayValue ?? "")]));
      return {
        ...none,
        player: top?.athlete?.shortName ?? top?.athlete?.displayName ?? "",
        ...(before ? s.seasonPlayer?.(value, numbers) : s.player?.(value, String(top?.summary ?? ""))),
      };
    };
    const total = (s: StatDef) => {
      if (!before) return s.total(totals, players);
      const from = seasonOf(s).total;
      return typeof from === "string" ? totals.get(from) ?? "" : from(totals, starters);
    };
    return l.stats.map((s) => ({ total: total(s), ...topPlayer(s) }));
  };

  const [away, home] = await Promise.all([side("away"), side("home")]);
  return l.stats
    .map((s, i): StatLine => {
      const season = before ? seasonOf(s) : undefined;
      const better = season?.better ?? s.better;
      return { label: season?.label ?? s.label, away: away[i], home: home[i], ...(better && { better }), ...(s.extra && { extra: true }) };
    })
    .filter((s) => s.away.total || s.home.total || s.away.player || s.home.player);
}

async function polls(l: League): Promise<LeaderList[]> {
  if (!l.polls) return [];
  const data = await getJson(`${site(l)}/rankings`);
  return l.polls.map(({ type, title }) => ({
    title,
    poll: true,
    rows: ((data?.rankings ?? []).find((r: any) => r.type === type)?.ranks ?? []).slice(0, 25).map((x: any) => ({
      player: x.team?.nickname ?? x.team?.location ?? "?",
      abbr: renamed(l, x.team?.abbreviation),
      value: x.recordSummary ?? "",
    })),
  }));
}

const LEADERS_PER_LIST = 10;

// The leaders from ESPN's other API, for when its ready-made lists fail, which they do now and
// then. This one only has the players' numbers, so their names are looked up. Without "qualified"
// it includes players with a game or two, and for college it has the smaller ones' players too.
async function coreLeaderData(l: League, limit: number): Promise<{ y: number; data: any }> {
  const { year } = (await getJson(core(l))).season;
  const load = (y: number) => getJson(`${core(l)}/seasons/${y}/types/2/leaders?limit=${limit}&qualified=true`).then((data) => ({ y, data }));
  return load(year).catch(() => load(year - 1)); // before opening day: last season's
}

const athleteId = (x: any) => idIn(x.athlete?.$ref, "athletes");
const teamIn = (teams: Team[], x: any) => teams.find((t) => t.id === idIn(x.team?.$ref, "teams"));

// The same shape as ESPN's ready-made lists, with names and teams filled in.
async function withNames(l: League, y: number, teams: Team[], list: any[]): Promise<any[]> {
  await loadPlayers(l, y, list.map(athleteId));
  return list.map((x: any) => ({
    ...x,
    athlete: { shortName: players.get(playerKey(l, y, athleteId(x)))?.name },
    team: { abbreviation: teamIn(teams, x)?.abbr },
  }));
}

async function coreLeaders(l: League, teams: Team[]): Promise<any[]> {
  const { y, data } = await coreLeaderData(l, l.group ? 400 : 50); // in college most of the first ones play for smaller colleges
  const cats: any[] = (data?.categories ?? [])
    .filter((c: any) => l.leaders.some((x) => x.name === c.name))
    .map((c: any) => ({ name: c.name, leaders: c.leaders.filter((x: any) => athleteId(x) && teamIn(teams, x)).slice(0, LEADERS_PER_LIST) }));
  return Promise.all(cats.map(async (c) => ({ name: c.name, leaders: await withNames(l, y, teams, c.leaders) })));
}

// A player's amount of one stat per team game, e.g. passes. It is one request per player, so
// the answers are kept for a while.
const PER_GAME_KEEP_MS = 6 * 3_600_000;
const perGameKnown = new Map<string, { at: number; perGame: number }>();
async function perGame(l: League, season: number, id: string, stat: string): Promise<number> {
  const key = `${l.key}/${season}/${id}/${stat}`;
  const known = perGameKnown.get(key);
  if (known && Date.now() - known.at < PER_GAME_KEEP_MS) return known.perGame;
  const [group, name] = stat.split(".");
  const data = await getJson(`${core(l)}/seasons/${season}/types/2/athletes/${id}/statistics`);
  const stats: any[] = (data?.splits?.categories ?? []).find((c: any) => c.name === group)?.stats ?? [];
  const num = (n: string) => Number(stats.find((s) => s.name === n)?.value) || 0;
  const games = num("teamGamesPlayed");
  const value = games ? num(name) / games : 0;
  perGameKnown.set(key, { at: Date.now(), perGame: value });
  return value;
}

// A list without the players who don't have enough of `minimum`, looked up in rank order
// until there are enough.
async function qualifiedLeaders(l: League, def: LeaderDef, teams: Team[]): Promise<any[]> {
  const { stat, perGame: needed } = def.minimum!;
  const { y, data } = await coreLeaderData(l, l.group ? 100 : 50);
  const candidates: any[] = ((data?.categories ?? []).find((c: any) => c.name === def.name)?.leaders ?? []).filter(
    (x: any) => athleteId(x) && teamIn(teams, x),
  );
  const found: any[] = [];
  for (let i = 0; i < candidates.length && found.length < LEADERS_PER_LIST; i += 6) {
    const batch = candidates.slice(i, i + 6);
    const enough = await Promise.all(batch.map(async (x) => (await perGame(l, y, athleteId(x), stat)) >= needed));
    found.push(...batch.filter((_, j) => enough[j]));
  }
  return withNames(l, y, teams, found.slice(0, LEADERS_PER_LIST));
}

export async function leaders(l: League, teams: Team[]): Promise<LeaderList[]> {
  const [cats, ranked, ...qualified] = await Promise.all([
    getJson(`https://site.web.api.espn.com/apis/site/v3/sports/${l.sport}/${l.key}/leaders?seasontype=2&limit=${LEADERS_PER_LIST}`)
      .then((data): any[] => data?.leaders?.categories ?? [])
      .catch(() => coreLeaders(l, teams)),
    polls(l),
    // Without its minimum such a list would be wrong, so it is left out if this fails.
    ...l.leaders.map((def) =>
      def.minimum
        ? qualifiedLeaders(l, def, teams).catch((err) => {
            console.error(`[Sports Desk] ${l.name}: ${def.title} failed:`, err);
            return [];
          })
        : undefined,
    ),
  ]);
  const stats: LeaderList[] = l.leaders
    .map(({ name, title, format }, i) => ({
      title,
      rows: ((qualified[i] as any[] | undefined) ?? cats.find((c) => c.name === name)?.leaders ?? []).map((x: any) => ({
        player: x.athlete?.shortName ?? x.athlete?.displayName ?? "?",
        abbr: renamed(l, x.team?.abbreviation),
        value: format ? format(x) : x.displayValue ?? String(x.value ?? ""),
      })),
    }));
  return [...ranked, ...stats].filter((c) => c.rows.length);
}

// ---------- season odds ----------

const PLAYERS_PER_LIST = 10;
const TEAMS_PER_LIST = 33; // three columns. Only college has more

// The chance a moneyline stands for: "-150" is 60%, "+400" is 20%.
const chance = (odds: string) => {
  const n = Number(odds);
  return n < 0 ? -n / (100 - n) : 100 / (100 + n);
};

const idIn = (ref: string | undefined, kind: "teams" | "athletes") => ref?.match(new RegExp(`/${kind}/(\\d+)`))?.[1] ?? "";

// Player names come one request at a time, so they are kept for good.
const players = new Map<string, { name: string; teamId: string }>();
const playerKey = (l: League, season: number, id: string) => `${l.key}/${season}/${id}`; // they change teams between seasons
async function loadPlayers(l: League, season: number, ids: string[]): Promise<void> {
  const todo = [...new Set(ids)].filter((id) => !players.has(playerKey(l, season, id)));
  const worker = async () => {
    for (let id = todo.shift(); id; id = todo.shift()) {
      const p = await getJson(`${core(l)}/seasons/${season}/athletes/${id}`)
        .catch(() => getJson(`${core(l)}/athletes/${id}`)); // for a season to come
      players.set(playerKey(l, season, id), { name: p.shortName ?? p.displayName ?? "?", teamId: idIn(p.team?.$ref, "teams") });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

// The season-long bets by name, each with its lines, most likely first.
type Line = { teamId: string; playerId: string; odds: string };
type Bet = { name: string; source: string; lines: Line[] };
async function bets(l: League, season: number): Promise<Bet[]> {
  const raw: any[] = l.odds.pages
    ? (await Promise.all(l.odds.pages.map((p) => getJson(`https://site.web.api.espn.com/apis/v3/sports/${l.sport}/${l.key}/futures?group=${p}`)))).flatMap((x) => x?.groups ?? [])
    : (await getJson(`${core(l)}/seasons/${season}/futures?limit=200`))?.items ?? [];
  return raw.map((bet) => {
    const book = bet.futures?.[0];
    return {
      name: bet.displayName,
      source: book?.provider?.name ?? "",
      lines: (book?.books ?? [])
        .map((b: any): Line => {
          const odds = b.value ?? b.displayValue;
          return {
            teamId: String(b.team?.id ?? idIn(b.team?.$ref, "teams")),
            playerId: String(b.athlete?.id ?? idIn(b.athlete?.$ref, "athletes")),
            odds: moneyline(/^even$/i.test(odds) ? 100 : odds),
          };
        })
        .filter((x: Line) => x.odds && (x.teamId || x.playerId))
        .sort((a: Line, b: Line) => chance(b.odds) - chance(a.odds)),
    };
  });
}

type Settled = "division" | "playoffs" | "out";

export async function seasonOdds(l: League, season: number, teams: Team[]): Promise<Omit<SeasonOdds, "updatedText">> {
  const { clinched } = l.odds;
  const [all, table] = await Promise.all([bets(l, season), clinched ? standings(l, season) : undefined]);
  const abbrOf = (id: string) => teams.find((t) => t.id === id)?.abbr ?? "";
  const lines = (market: string) => all.find((b) => b.name === market)?.lines ?? [];
  // All chances in a bet with one winner add up to 100% plus the sportsbook's cut. Well
  // under that means the favorite is missing.
  const isPartial = (x: { odds: string }[]) => x.reduce((sum, y) => sum + chance(y.odds), 0) < 0.9;

  const found = l.odds.lists.map((m) => ({ ...m, all: lines(m.market) })).filter((m) => m.all.length);
  const shown = found.map((m) => ({ ...m, top: m.all.filter((x, i) => i < (x.teamId ? TEAMS_PER_LIST : PLAYERS_PER_LIST)) }));
  await loadPlayers(l, season, shown.flatMap((m) => m.top.map((x) => x.playerId)).filter(Boolean));
  const entry = (x: Line): OddsEntry => {
    const p = players.get(playerKey(l, season, x.playerId));
    return p ? { abbr: abbrOf(p.teamId), player: p.name, odds: x.odds } : { abbr: abbrOf(x.teamId), odds: x.odds };
  };
  const lists: OddsList[] = shown.map((m) => ({
    key: m.key,
    title: m.title,
    entries: m.top.map(entry),
    partial: !m.manyWin && isPartial(m.all),
  }));

  // What each team has already won or lost.
  const settled: Record<string, Settled> = {};
  const eachDivision: DivisionOdds[] = (table?.children ?? []).flatMap((conf: any) =>
    (conf.children ?? []).map((d: any) => {
      const rows = (d.standings?.entries ?? []).map((e: any) => {
        const stat = (name: string) => (e.stats ?? []).find((s: any) => s.name === name);
        return { abbr: abbrOf(String(e.team?.id)), seed: Number(stat("playoffSeed")?.value ?? 99), mark: stat("clincher")?.displayValue ?? "" };
      });
      if (clinched) for (const r of rows) {
        if (clinched.division.test(r.mark)) settled[r.abbr] = "division";
        else if (clinched.playoffs.test(r.mark)) settled[r.abbr] = "playoffs";
        else if (clinched.out.test(r.mark)) settled[r.abbr] = "out";
      }
      const winner = rows.find((r: any) => settled[r.abbr] === "division");
      const leader = rows.reduce((a: any, b: any) => (b.seed < a.seed ? b : a), { abbr: "", seed: 99 });
      const name = (l.odds.divisionName ?? String)(String(d.name).replace(/ Division$/, ""));
      const odds = lines(`${name} Division Winner`);
      let note = "";
      if (winner) note = `${winner.abbr} clinched`;
      else if (isPartial(odds)) note = leader.abbr ? `${leader.abbr} leads, no odds posted` : "No odds posted";
      return { name, entries: winner ? [] : odds.map(entry), note };
    }),
  );
  // Nothing to show if there are no odds on them at all and none is decided.
  const divisions = eachDivision.some((d) => d.entries.length) || Object.values(settled).includes("division") ? eachDivision : [];

  // Each team's odds side by side.
  const oddsIn = (entries: OddsEntry[] | undefined, abbr: string) => entries?.find((e) => e.abbr === abbr)?.odds;
  const cell = (abbr: string, { kind, lists: keys }: League["odds"]["columns"][number]): string => {
    const state = settled[abbr];
    if (kind === "division" && state === "division") return "Won";
    if (kind === "playoffs" && (state === "division" || state === "playoffs")) return "In";
    if (kind !== "open" && state === "out") return "Out";
    const from = kind === "division" ? divisions.map((d) => d.entries) : keys.map((k) => found.find((m) => m.key === k)?.all.filter((x) => x.teamId).map(entry));
    for (const entries of from) {
      const odds = oddsIn(entries, abbr);
      if (odds) return odds;
    }
    return "-";
  };
  // Some bets only exist for part of the season.
  const columns = l.odds.columns.filter((c) => (c.kind === "division" && divisions.length > 0) || c.lists.some((k) => lists.some((x) => x.key === k)));
  return {
    source: all[0]?.source ?? "",
    divisions,
    lists,
    columns: columns.map((c) => c.title),
    byTeam: Object.fromEntries(teams.map((t) => [t.abbr, columns.map((c) => cell(t.abbr, c))])),
  };
}

// ---------- standings ----------

// By division, best first. ESPN lists a division's teams in no order, but numbers every team
// by its place in the conference, after the tiebreakers, which also puts a division in order.
export async function standingsTable(l: League, teams: Team[], favorites: string[] = []): Promise<Omit<Standings, "updatedText">> {
  const withChances = !!l.standings?.chances;
  const [table, top25, chances, races] = await Promise.all([
    l.standings?.pollOnly ? undefined : standings(l),
    l.standings?.top25 ? topPoll(l) : undefined,
    // Extras: if ESPN fails them, the standings still come.
    withChances ? playoffChances(l, teams).catch(() => undefined) : undefined,
    withChances ? Promise.all(favorites.map((abbr) => raceOf(l, teams, abbr).catch(() => undefined))) : undefined,
  ]);
  const clinched = l.odds.clinched;
  const divisions: StandingGroup[] = [];
  for (const conference of table?.children ?? []) {
    // College basketball: conferences with no divisions, each a page of its own.
    const groups = conference.children?.length ? conference.children : [{ ...conference, name: conference.shortName ?? conference.name }];
    const flat = !conference.children?.length;
    for (const division of groups) {
      const rows = (division.standings?.entries ?? []).map((e: any): StandingRow => {
        const stat = (name: string) => e.stats?.find((s: any) => s.name === name || s.type === name);
        const text = (name: string) => String(stat(name)?.displayValue ?? "");
        const mark = text("clincher");
        const ties = Number(stat("ties")?.value ?? 0);
        const hockey = l.sport === "hockey";
        // "7-2-1, 0 PTS" in hockey: the points of a part of the season mean nothing.
        const games = (name: string) => text(name).replace(/,.*$/, "");
        return {
          abbr: teams.find((t) => t.id === String(e.team?.id))?.abbr ?? renamed(l, e.team?.abbreviation),
          seed: Number(stat("playoffSeed")?.value) || 0,
          // Hockey: wins, regulation losses and overtime losses.
          record: `${text("wins") || 0}-${text("losses") || 0}${hockey ? `-${text("otLosses") || 0}` : ties ? `-${ties}` : ""}`,
          pct: text("winPercent"),
          gb: text("gamesBehind") || "-",
          div: games("vsdiv") || text("divisionRecord"),
          conf: games("vsconf"),
          // Basketball: per game, as ESPN shows it, so it compares across games played.
          diff: l.sport === "basketball" ? text("differential") : text("pointDifferential"),
          streak: text("streak"),
          ...(stat("lasttengames") ? { last10: games("lasttengames") } : undefined),
          ...(hockey ? { gp: text("gamesPlayed"), points: text("points") } : undefined),
          ...(stat("Home") ? { home: text("Home"), road: text("Road") } : undefined),
          clinched:
            mark === "*" ? "bye"
            : clinched?.division.test(mark) ? "division"
            : clinched?.playoffs.test(mark) ? "playoffs"
            : clinched?.out.test(mark) ? "out"
            : "",
        };
      });
      rows.sort((a: StandingRow, b: StandingRow) => (a.seed || 99) - (b.seed || 99));
      // "American League East" to "AL East".
      const name = String(division.name).replace(/^American League\b/, "AL").replace(/^National League\b/, "NL");
      if (rows.length) divisions.push({ name, conference: flat ? "" : String(conference.abbreviation ?? conference.name), rows });
    }
  }
  const playIn = l.standings?.playIn;
  if (chances) settleChances(chances, divisions.flatMap((d) => d.rows));
  const raced = (races ?? []).filter((r): r is Race => !!r);
  return {
    league: l.key,
    divisions,
    playoffSpots: l.standings?.playoffSpots ?? 0,
    ...(playIn ? { playIn } : undefined),
    ...(top25 ? { top25 } : undefined),
    ...(chances ? { chances } : undefined),
    ...(raced.length ? { races: raced } : undefined),
  };
}

// ESPN's simulations round: Buffalo can be "100%" a week before it has clinched anything. Only
// the standings' marks make a chance certain. 100% to make the playoffs only once a spot is
// clinched (to win the division, once it is won), 0% only once ESPN marks the team out; until
// then at most 99.9 (">99%") and at least 0.01 ("<1%"). Rounds after the playoffs are never
// certain in the regular season. ESPN has no mark for being out of a division race, so a
// division's 0% stays.
function settleChances(chances: Record<string, Chances>, rows: StandingRow[]): void {
  const between = (n: number, low: number, high: number) => (isFinite(n) ? Math.min(high, Math.max(low, n)) : n);
  for (const r of rows) {
    const c = chances[r.abbr];
    if (!c) continue;
    if (r.clinched === "out") {
      chances[r.abbr] = { playoffs: 0, division: 0, divRound: 0, confGame: 0, superBowl: 0, title: 0 };
      continue;
    }
    const inPlayoffs = r.clinched === "bye" || r.clinched === "division" || r.clinched === "playoffs";
    const wonDivision = r.clinched === "bye" || r.clinched === "division";
    c.playoffs = inPlayoffs ? 100 : between(c.playoffs, 0.01, 99.9);
    c.division = wonDivision ? 100 : between(c.division, 0, 99.9);
    c.divRound = r.clinched === "bye" ? 100 : between(c.divRound, 0.01, 99.9);
    c.confGame = between(c.confGame, 0.01, 99.9);
    c.superBowl = between(c.superBowl, 0.01, 99.9);
    c.title = between(c.title, 0.01, 99.9);
  }
}

// NFL: ESPN's FPI chances for every team, from its season simulations.
async function playoffChances(l: League, teams: Team[]): Promise<Record<string, Chances>> {
  const { year } = (await getJson(core(l))).season;
  const data = await getJson(`${core(l)}/seasons/${year}/powerindex?limit=40`);
  const out: Record<string, Chances> = {};
  for (const item of data?.items ?? []) {
    const abbr = teams.find((t) => t.id === idIn(item.team?.$ref, "teams"))?.abbr;
    if (!abbr) continue;
    const p = (name: string) => {
      const v = Number((item.predictives ?? []).find((x: any) => x.name === name)?.value);
      return isFinite(v) ? Math.round(v * 10) / 10 : NaN; // already in percent: 0.6 is 0.6%
    };
    out[abbr] = { playoffs: p("probmakeplayoffs"), division: p("probwindiv"), divRound: p("probmakedivplayoffs"), confGame: p("probmakeconfchamp"), superBowl: p("probmaketitlegame"), title: p("probwintitle") };
  }
  return out;
}

// NFL: a team's games left in the regular season.
async function raceOf(l: League, teams: Team[], abbr: string): Promise<Race | undefined> {
  const team = teams.find((t) => t.abbr === abbr);
  if (!team) return undefined;
  const data = await getJson(`${site(l)}/teams/${team.id}/schedule?seasontype=2`);
  const left = (data?.events ?? [])
    .filter((ev: any) => ev.competitions?.[0]?.status?.type?.state === "pre")
    .map((ev: any) => {
      const comp = ev.competitions[0];
      const them = (comp.competitors ?? []).find((c: any) => String(c.team?.id) !== team.id);
      const us = (comp.competitors ?? []).find((c: any) => String(c.team?.id) === team.id);
      return { opp: renamed(l, them?.team?.abbreviation), home: us?.homeAway === "home", day: startText(l, ev.date, comp.timeValid !== false).day };
    });
  return { abbr, left };
}

// College: the first of the league's polls that has teams (football's CFP rankings only come
// from November; before that the AP poll).
async function topPoll(l: League): Promise<Standings["top25"]> {
  const data = await getJson(`${site(l)}/rankings`);
  for (const { type, title } of l.polls ?? []) {
    const ranks: any[] = (data?.rankings ?? []).find((r: any) => r.type === type)?.ranks ?? [];
    if (!ranks.length) continue;
    const rows = ranks.slice(0, 25).map((x: any): RankRow => ({
      rank: Number(x.current) || 0,
      abbr: renamed(l, x.team?.abbreviation),
      record: String(x.recordSummary ?? ""),
      previous: Number(x.previous) || 0,
    }));
    return { title, rows };
  }
  return undefined;
}
