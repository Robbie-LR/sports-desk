// Reads one league's data from ESPN's public site API and trims it to the shapes in
// shared/types.ts. The API is free and keyless but UNOFFICIAL and undocumented, so
// everything that knows its formats lives in this file, schedule.ts and leagues/.
import type { DivisionOdds, Game, GameState, LeaderList, Odds, OddsEntry, OddsList, SeasonOdds, SideStat, StatLine, Team, TeamGroup } from "../shared/types";
import type { League, TopPlayer } from "./league";
import type { When } from "./schedule";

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

const standings = (l: League) => getJson(`https://site.api.espn.com/apis/v2/sports/${l.sport}/${l.key}/standings?level=3`);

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
        logo: conferenceLogo(id, onWhite),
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

const conferenceLogo = (id: string, onWhite: boolean) =>
  // The Sun Belt only has the version for light backgrounds, which shows well on black too.
  smallLogo(`https://a.espncdn.com/i/teamlogos/ncaa_conf/${onWhite || id === "37" ? "500" : "500-dark"}/${id}.png`);

// ---------- games ----------

// Start of a game in this PC's time zone. The Car Thing can't do this itself: its clock is
// set to UTC and its browser can't format times.
function startText(l: League, date: string | undefined, timeKnown: boolean): Pick<Game, "start" | "day" | "time" | "when"> {
  const d = new Date(date ?? "");
  if (isNaN(d.getTime())) return { start: 0, day: "", time: "TBD", when: "TBD" };
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  const time = timeKnown ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "TBD";
  return { start: d.getTime(), day: `${weekday} ${d.getMonth() + 1}/${d.getDate()}`, time, when: `${l.schedule.day(d) || weekday} ${time}` };
}

// Very short status for the narrow scores column: "F", "3rd", "Half", "Sat" or "7:30".
function briefStatus(state: GameState, detail: string, day: string, time: string): string {
  if (state === "pre") return (day || time).split(" ")[0];
  if (state === "in") return detail.replace("Halftime", "Half").replace("Shootout", "SO").split(" ").pop() ?? "";
  if (/postponed|cancel/i.test(detail)) return "PPD";
  return /OT|SO/.test(detail) ? detail.replace("Final", "F") : "F";
}

const moneyline = (v: unknown) => {
  const n = Number(v);
  return v == null || v === "" || !isFinite(n) ? "" : n > 0 ? `+${n}` : String(n);
};

// "BUF -2.5", with the abbreviation we use for that team.
const lineText = (l: League, details: string) => details.replace(/^\S+/, (abbr) => renamed(l, abbr));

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
// last one for two days, then the next one.
const KEEP_RESULT_MS = 48 * 3_600_000;
function pickRepeats(list: Timed[]): Record<string, string> {
  const byTeam = new Map<string, Timed[]>();
  for (const x of [...list].sort((a, b) => a.at - b.at)) {
    for (const { abbr } of [x.game.away, x.game.home]) byTeam.set(abbr, [...(byTeam.get(abbr) ?? []), x]);
  }
  const out: Record<string, string> = {};
  for (const [abbr, mine] of byTeam) {
    if (mine.length < 2) continue;
    const done = mine.filter((x) => x.game.state === "post");
    const last = done[done.length - 1];
    const now = mine.find((x) => x.game.state === "in");
    const next = mine.find((x) => x.game.state === "pre");
    const show = now ?? (last && (!next || Date.now() - last.at < KEEP_RESULT_MS) ? last : next);
    if (show) out[abbr] = show.game.id;
  }
  return out;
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
  const load = (k?: string) => getJson(`${site(l)}/scoreboard${l.schedule.query(k)}`);
  let data = await load(key);
  let when = l.schedule.read(data, key);
  if (when.instead) {
    data = await load(when.instead);
    when = { ...l.schedule.read(data, when.instead), current: when.current };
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
      return {
        abbr,
        ...(rank >= 1 && rank <= 25 ? { rank } : undefined),
        score: c.score ?? "",
        record: c.records?.[0]?.summary ?? "",
      };
    };
    const state = (ev.status?.type?.state ?? "pre") as GameState;
    if (state === "pre" && ev.date) starts.push(Date.parse(ev.date));
    const detail = ev.status?.type?.shortDetail ?? "";
    const start = startText(l, ev.date, comp.timeValid !== false);
    const headline = String(comp.notes?.[0]?.headline ?? "");

    // Only upcoming games: once a game starts, odds here would be live ones.
    const line = state === "pre" ? comp.odds?.find((o: any) => o?.details) : undefined;
    const odds: Odds | undefined = line && {
      line: lineText(l, line.details),
      total: line.overUnder != null ? String(line.overUnder) : "",
      awayMl: moneyline(line.moneyline?.away?.close?.odds),
      homeMl: moneyline(line.moneyline?.home?.close?.odds),
    };
    const game: Game = {
      id: String(ev.id),
      state,
      detail,
      brief: briefStatus(state, detail, l.schedule.day(new Date(ev.date)), start.time),
      ...start,
      note: headline && (l.note?.(headline) ?? ""),
      home: side("home"),
      away: side("away"),
      situation: state === "in" && comp.situation ? l.situation?.(comp.situation) ?? "" : "",
      tv: l.tv?.(comp.broadcast ?? "") ?? comp.broadcast ?? "",
      stats: [],
      odds,
    };
    return { game, at: Date.parse(ev.date) || 0 };
  });
  const byes = (data?.week?.teamsOnBye ?? []).map((t: any) => renamed(l, t.abbreviation)).filter(Boolean);
  return {
    ...when,
    season: data?.season?.year ?? data?.leagues?.[0]?.season?.year,
    games: inOrder(list, when.long).map((x) => x.game),
    repeats: pickRepeats(list),
    byes,
    starts,
    opponents: [...opponents.values()],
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

const byName = (stats: any[] | undefined) =>
  new Map<string, string>((stats ?? []).map((s: any) => [s.name, String(s.displayValue ?? "")]));

async function seasonTotals(l: League, teamId: string): Promise<Map<string, string>> {
  const data = await getJson(`${site(l)}/teams/${teamId}/statistics`);
  return byName((data?.results?.stats?.categories ?? []).flatMap((cat: any) => cat.stats ?? []));
}

// Both teams' numbers with each team's top player: from the game itself, or for the season
// so far if it hasn't started.
export async function matchup(l: League, game: Game): Promise<StatLine[]> {
  const data = await getJson(`${site(l)}/summary?event=${game.id}`);
  const of = (list: any[] | undefined, abbr: string) => (list ?? []).find((x) => renamed(l, x.team?.abbreviation) === abbr);
  const before = game.state === "pre";

  const side = async (homeAway: "home" | "away"): Promise<SideStat[]> => {
    const { abbr } = game[homeAway];
    const box = of(data?.boxscore?.teams, abbr);
    const known = Number(box?.team?.id) > 0; // a playoff opponent can still be "TBD", with a negative number
    const totals =
      before && l.seasonStats === "team"
        ? known ? await seasonTotals(l, box.team.id) : new Map<string, string>()
        : byName(box?.statistics);
    const players: any[] = of(data?.boxscore?.players, abbr)?.statistics ?? [];
    const leaders: any[] = of(data?.leaders, abbr)?.leaders ?? [];
    const goalies: any[] = data?.goalies?.[`${homeAway}Team`]?.athletes ?? [];
    const none: TopPlayer = { player: "", text: "", long: "" };

    const topPlayer = (s: League["stats"][number]): TopPlayer => {
      const find = before ? s.season.top?.(goalies) : s.top?.(players);
      if (find) return find;
      const top = leaders.find((x) => x.name === (before ? s.season.leader : s.leader))?.leaders?.[0];
      const value = String(top?.displayValue ?? "");
      const numbers = new Map<string, string>((top?.statistics ?? []).map((x: any) => [x.abbreviation, String(x.displayValue ?? "")]));
      return {
        ...none,
        player: top?.athlete?.shortName ?? top?.athlete?.displayName ?? "",
        ...(before ? s.seasonPlayer?.(value, numbers) : s.player?.(value, String(top?.summary ?? ""))),
      };
    };
    return l.stats.map((s) => ({ total: before ? totals.get(s.season.total) ?? "" : s.total(totals, players), ...topPlayer(s) }));
  };

  const [away, home] = await Promise.all([side("away"), side("home")]);
  return l.stats
    .map((s, i) => ({ label: before ? s.season.label : s.label, away: away[i], home: home[i] }))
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

export async function leaders(l: League): Promise<LeaderList[]> {
  const [data, ranked] = await Promise.all([
    getJson(`https://site.web.api.espn.com/apis/site/v3/sports/${l.sport}/${l.key}/leaders?seasontype=2&limit=10`),
    polls(l),
  ]);
  const cats: any[] = data?.leaders?.categories ?? [];
  const stats: LeaderList[] = l.leaders
    .map(({ name, title, format }) => ({
      title,
      rows: (cats.find((c) => c.name === name)?.leaders ?? []).map((x: any) => ({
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
const players = new Map<string, { name: string; teamId: string }>(); // by league and ESPN's id
async function loadPlayers(l: League, season: number, ids: string[]): Promise<void> {
  const todo = [...new Set(ids)].filter((id) => !players.has(`${l.key}/${id}`));
  const worker = async () => {
    for (let id = todo.shift(); id; id = todo.shift()) {
      const p = await getJson(`${core(l)}/seasons/${season}/athletes/${id}`);
      players.set(`${l.key}/${id}`, { name: p.shortName ?? p.displayName ?? "?", teamId: idIn(p.team?.$ref, "teams") });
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
  const [all, table] = await Promise.all([bets(l, season), clinched ? standings(l) : undefined]);
  const abbrOf = (id: string) => teams.find((t) => t.id === id)?.abbr ?? "";
  const lines = (market: string) => all.find((b) => b.name === market)?.lines ?? [];
  // All chances in a bet with one winner add up to 100% plus the sportsbook's cut. Well
  // under that means the favorite is missing.
  const isPartial = (x: { odds: string }[]) => x.reduce((sum, y) => sum + chance(y.odds), 0) < 0.9;

  const found = l.odds.lists.map((m) => ({ ...m, all: lines(m.market) })).filter((m) => m.all.length);
  const shown = found.map((m) => ({ ...m, top: m.all.filter((x, i) => i < (x.teamId ? TEAMS_PER_LIST : PLAYERS_PER_LIST)) }));
  await loadPlayers(l, season, shown.flatMap((m) => m.top.map((x) => x.playerId)).filter(Boolean));
  const entry = (x: Line): OddsEntry => {
    const p = players.get(`${l.key}/${x.playerId}`);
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
      const name = String(d.name).replace(/ Division$/, "");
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
