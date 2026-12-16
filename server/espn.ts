// Reads one league's data from ESPN's public site API and trims it to the shapes in
// shared/types.ts. The API is free and keyless but UNOFFICIAL and undocumented, so
// everything that knows its formats lives in this file, schedule.ts and leagues/.
import type { DivisionOdds, Game, GameState, LeaderList, Odds, OddsEntry, OddsList, SeasonOdds, SideStat, StatLine, Team } from "../shared/types";
import type { League } from "./league";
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
  href.replace(/^https:\/\/a\.espncdn\.com(\/i\/.+\.png)$/, "https://a.espncdn.com/combiner/i?img=$1&w=200&h=200");

export const leagueLogo = (l: League) => smallLogo(`https://a.espncdn.com/i/teamlogos/leagues/500-dark/${l.key}.png`);

const renamed = (l: League, abbr: string | undefined) => (abbr && l.rename?.[abbr]) ?? abbr ?? "";

export async function teams(l: League): Promise<Team[]> {
  const data = await getJson(`${site(l)}/teams`);
  const list: any[] = data?.sports?.[0]?.leagues?.[0]?.teams ?? [];
  return list
    .map(({ team: t }) => ({
      id: String(t.id),
      abbr: renamed(l, t.abbreviation),
      name: t.displayName,
      short: t.shortDisplayName ?? t.name,
      color: t.color ?? "444444",
      alt: t.alternateColor ?? "",
      logo: smallLogo((t.logos?.find((x: any) => x.rel?.includes("dark")) ?? t.logos?.[0])?.href ?? ""),
    }))
    .sort((a, b) => a.abbr.localeCompare(b.abbr));
}

// ---------- games ----------

// Start of a game in this PC's time zone. The Car Thing can't do this itself: its clock is
// set to UTC and its browser can't format times.
function startText(date: string | undefined, timeKnown: boolean): { day: string; time: string } {
  const d = new Date(date ?? "");
  if (isNaN(d.getTime())) return { day: "", time: "TBD" };
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  return {
    day: `${weekday} ${d.getMonth() + 1}/${d.getDate()}`,
    time: timeKnown ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "TBD",
  };
}

// Very short status for the narrow scores column: "F", "3rd", "Half", "Sat" or "7:30".
function briefStatus(l: League, state: GameState, detail: string, start: { day: string; time: string }): string {
  if (state === "pre") return l.schedule.sameDay ? start.time.split(" ")[0] : start.day.split(" ")[0];
  if (state === "in") return detail.replace("Halftime", "Half").split(" ").pop() ?? "";
  if (/postponed|cancel/i.test(detail)) return "PPD";
  return /OT/.test(detail) ? detail.replace("Final", "F") : "F";
}

const moneyline = (v: unknown) => {
  const n = Number(v);
  return v == null || v === "" || !isFinite(n) ? "" : n > 0 ? `+${n}` : String(n);
};

// "BUF -2.5", with the abbreviation we use for that team.
const lineText = (l: League, details: string) => details.replace(/^\S+/, (abbr) => renamed(l, abbr));

export type Scoreboard = When & { season: number; games: Game[]; byes: string[]; starts: number[] };

// The games of the current week or day, or those of the period with this key.
export async function scoreboard(l: League, key?: string): Promise<Scoreboard> {
  const load = (k?: string) => getJson(`${site(l)}/scoreboard${l.schedule.query(k)}`);
  let data = await load(key);
  let when = l.schedule.read(data, key);
  if (when.instead) {
    data = await load(when.instead);
    when = { ...l.schedule.read(data, when.instead), instead: undefined };
  }

  const starts: number[] = [];
  const games: Game[] = (data?.events ?? []).map((ev: any) => {
    const comp = ev.competitions?.[0] ?? {};
    const side = (homeAway: string) => {
      const c = (comp.competitors ?? []).find((x: any) => x.homeAway === homeAway) ?? {};
      return {
        abbr: renamed(l, c.team?.abbreviation) || "?",
        score: c.score ?? "",
        record: c.records?.[0]?.summary ?? "",
      };
    };
    const state = (ev.status?.type?.state ?? "pre") as GameState;
    if (state === "pre" && ev.date) starts.push(Date.parse(ev.date));
    const detail = ev.status?.type?.shortDetail ?? "";
    const start = startText(ev.date, comp.timeValid !== false);

    // Only upcoming games: once a game starts, odds here would be live ones.
    const line = state === "pre" ? comp.odds?.find((o: any) => o?.details) : undefined;
    const odds: Odds | undefined = line && {
      line: lineText(l, line.details),
      total: line.overUnder != null ? String(line.overUnder) : "",
      awayMl: moneyline(line.moneyline?.away?.close?.odds),
      homeMl: moneyline(line.moneyline?.home?.close?.odds),
    };
    return {
      id: String(ev.id),
      state,
      detail,
      brief: briefStatus(l, state, detail, start),
      ...start,
      home: side("home"),
      away: side("away"),
      situation: state === "in" && comp.situation ? l.situation?.(comp.situation) ?? "" : "",
      tv: comp.broadcast ?? "",
      stats: [],
      odds,
    };
  });
  const byes = (data?.week?.teamsOnBye ?? []).map((t: any) => renamed(l, t.abbreviation)).filter(Boolean);
  return { ...when, season: data?.season?.year ?? data?.leagues?.[0]?.season?.year, games, byes, starts };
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

  const side = async (abbr: string): Promise<SideStat[]> => {
    const box = of(data?.boxscore?.teams, abbr);
    const totals =
      before && l.seasonStats === "team"
        ? box?.team?.id ? await seasonTotals(l, box.team.id) : new Map<string, string>()
        : byName(box?.statistics);
    const players: any[] = of(data?.boxscore?.players, abbr)?.statistics ?? [];
    const leaders: any[] = of(data?.leaders, abbr)?.leaders ?? [];
    return l.stats.map((s) => {
      const top = leaders.find((x) => x.name === (before ? s.season.leader : s.leader))?.leaders?.[0];
      const value = String(top?.displayValue ?? "");
      return {
        total: before ? totals.get(s.season.total) ?? "" : s.total(totals, players),
        player: top?.athlete?.shortName ?? top?.athlete?.displayName ?? "",
        ...(before ? s.seasonPlayer(value) : s.player(value, String(top?.summary ?? ""))),
      };
    });
  };

  const [away, home] = await Promise.all([side(game.away.abbr), side(game.home.abbr)]);
  return l.stats
    .map((s, i) => ({ label: before ? s.season.label : s.label, away: away[i], home: home[i] }))
    .filter((s) => s.away.total || s.home.total || s.away.player || s.home.player);
}

export async function leaders(l: League): Promise<LeaderList[]> {
  const data = await getJson(`https://site.web.api.espn.com/apis/site/v3/sports/${l.sport}/${l.key}/leaders?seasontype=2&limit=10`);
  const cats: any[] = data?.leaders?.categories ?? [];
  return l.leaders
    .map(({ name, title, format }) => ({
      title,
      rows: (cats.find((c) => c.name === name)?.leaders ?? []).map((x: any) => ({
        player: x.athlete?.shortName ?? x.athlete?.displayName ?? "?",
        abbr: renamed(l, x.team?.abbreviation),
        value: format ? format(x) : x.displayValue ?? String(x.value ?? ""),
      })),
    }))
    .filter((c) => c.rows.length);
}

// ---------- season odds ----------

const PLAYERS_PER_LIST = 10;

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

type Settled = "division" | "playoffs" | "out";

export async function seasonOdds(l: League, season: number, teams: Team[]): Promise<Omit<SeasonOdds, "updatedText">> {
  const [futures, standings] = await Promise.all([
    getJson(`${core(l)}/seasons/${season}/futures?limit=200`),
    getJson(`https://site.api.espn.com/apis/v2/sports/${l.sport}/${l.key}/standings?level=3`),
  ]);
  const abbrOf = (id: string) => teams.find((t) => t.id === id)?.abbr ?? "";

  // One bet's lines, most likely first.
  const lines = (market: string): { teamId: string; playerId: string; odds: string }[] => {
    const item = (futures?.items ?? []).find((i: any) => i.displayName === market);
    return (item?.futures?.[0]?.books ?? [])
      .map((b: any) => ({
        teamId: idIn(b.team?.$ref, "teams"),
        playerId: idIn(b.athlete?.$ref, "athletes"),
        odds: moneyline(/^even$/i.test(b.value) ? 100 : b.value),
      }))
      .filter((x: any) => x.odds && (x.teamId || x.playerId))
      .sort((a: any, b: any) => chance(b.odds) - chance(a.odds));
  };
  // All chances in a bet with one winner add up to 100% plus the sportsbook's cut. Well
  // under that means the favorite is missing.
  const isPartial = (x: { odds: string }[]) => x.reduce((sum, y) => sum + chance(y.odds), 0) < 0.9;

  const found = l.odds.lists.map((m) => ({ ...m, all: lines(m.market) })).filter((m) => m.all.length);
  const shown = found.map((m) => ({ ...m, top: m.all.filter((x, i) => x.teamId || i < PLAYERS_PER_LIST) }));
  await loadPlayers(l, season, shown.flatMap((m) => m.top.map((x) => x.playerId)).filter(Boolean));
  const entry = (x: { teamId: string; playerId: string; odds: string }): OddsEntry => {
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
  const { clinched } = l.odds;
  const divisions: DivisionOdds[] = (standings?.children ?? []).flatMap((conf: any) =>
    (conf.children ?? []).map((d: any) => {
      const rows = (d.standings?.entries ?? []).map((e: any) => {
        const stat = (name: string) => (e.stats ?? []).find((s: any) => s.name === name);
        return { abbr: abbrOf(String(e.team?.id)), seed: Number(stat("playoffSeed")?.value ?? 99), mark: stat("clincher")?.displayValue ?? "" };
      });
      for (const r of rows) {
        if (clinched.division.test(r.mark)) settled[r.abbr] = "division";
        else if (clinched.playoffs.test(r.mark)) settled[r.abbr] = "playoffs";
        else if (clinched.out.test(r.mark)) settled[r.abbr] = "out";
      }
      const winner = rows.find((r: any) => settled[r.abbr] === "division");
      const leader = rows.reduce((a: any, b: any) => (b.seed < a.seed ? b : a), { abbr: "", seed: 99 });
      const odds = lines(`${d.name} Division Winner`);
      let note = "";
      if (winner) note = `${winner.abbr} clinched`;
      else if (isPartial(odds)) note = leader.abbr ? `${leader.abbr} leads, no odds posted` : "No odds posted";
      return { name: d.name, entries: winner ? [] : odds.map(entry), note };
    }),
  );

  // Each team's odds side by side.
  const oddsIn = (entries: OddsEntry[] | undefined, abbr: string) => entries?.find((e) => e.abbr === abbr)?.odds;
  const cell = (abbr: string, { kind, lists: keys }: League["odds"]["columns"][number]): string => {
    const state = settled[abbr];
    if (kind === "division" && state === "division") return "Won";
    if (kind === "playoffs" && (state === "division" || state === "playoffs")) return "In";
    if (kind !== "open" && state === "out") return "Out";
    const from = kind === "division" ? divisions.map((d) => d.entries) : keys.map((k) => lists.find((x) => x.key === k)?.entries);
    for (const entries of from) {
      const odds = oddsIn(entries, abbr);
      if (odds) return odds;
    }
    return "-";
  };
  const { columns } = l.odds;
  return {
    source: futures?.items?.[0]?.futures?.[0]?.provider?.name ?? "",
    divisions,
    lists,
    columns: columns.map((c) => c.title),
    byTeam: Object.fromEntries(teams.map((t) => [t.abbr, columns.map((c) => cell(t.abbr, c))])),
  };
}
