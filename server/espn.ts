// Reads NFL data from ESPN's public site API and trims it to the shapes in shared/nfl.ts.
// The API is free and keyless but UNOFFICIAL and undocumented, so everything that knows
// its formats lives in this file.
import type { DivisionOdds, Game, GameState, Leader, Odds, OddsEntry, OddsList, SeasonOdds, SideStat, StatLine, Team, Week } from "../shared/nfl";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const CORE = "https://sports.core.api.espn.com/v2/sports/football/leagues/nfl";
const STANDINGS_URL = "https://site.api.espn.com/apis/v2/sports/football/nfl/standings?level=3";
const LEADERS_URL =
  "https://site.web.api.espn.com/apis/site/v3/sports/football/nfl/leaders?seasontype=2&limit=10";

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { "User-Agent": "NFL-Desk-DeskThing-App" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

// ESPN's logos are 500x500, about 1 MB each once decoded. The Car Thing has so little
// memory that 32 of them get the app's page killed, so ask ESPN to resize them.
// 200px covers the largest size shown.
const smallLogo = (href: string) =>
  href.replace(/^https:\/\/a\.espncdn\.com(\/i\/.+\.png)$/, "https://a.espncdn.com/combiner/i?img=$1&w=200&h=200");

export async function teams(): Promise<Team[]> {
  const data = await getJson(`${BASE}/teams`);
  const list: any[] = data?.sports?.[0]?.leagues?.[0]?.teams ?? [];
  return list
    .map(({ team: t }) => ({
      id: String(t.id),
      abbr: t.abbreviation,
      name: t.displayName,
      short: t.shortDisplayName ?? t.name,
      color: t.color ?? "444444",
      alt: t.alternateColor ?? "",
      logo: smallLogo((t.logos?.find((l: any) => l.rel?.includes("dark")) ?? t.logos?.[0])?.href ?? ""),
    }))
    .sort((a, b) => a.abbr.localeCompare(b.abbr));
}

// Kickoff in this PC's time zone. The Car Thing can't do this itself: its clock is set
// to UTC and its browser can't format times.
function kickoff(date: string | undefined, timeKnown: boolean): { day: string; time: string } {
  const d = new Date(date ?? "");
  if (isNaN(d.getTime())) return { day: "", time: "TBD" };
  const weekday = d.toLocaleDateString("en-US", { weekday: "short" });
  return {
    day: `${weekday} ${d.getMonth() + 1}/${d.getDate()}`,
    time: timeKnown ? d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }) : "TBD",
  };
}

const moneyline = (v: unknown) => {
  const n = Number(v);
  return v == null || v === "" || !isFinite(n) ? "" : n > 0 ? `+${n}` : String(n);
};

// Every week that can be picked: the regular season, plus each playoff round once it
// begins (before that ESPN only has placeholders for its games).
function listWeeks(data: any): Week[] {
  const out: Week[] = [];
  for (const part of data?.leagues?.[0]?.calendar ?? []) {
    if (part.value !== "2" && part.value !== "3") continue;
    for (const e of part.entries ?? []) {
      if (part.value === "3" && !(Date.parse(e.startDate) <= Date.now())) continue;
      const label = String(e.alternateLabel ?? e.label).replace(" Round", "").replace("Conference Championship", "Conf. Champ.");
      out.push({ key: `${part.value}-${e.value}`, label, dates: e.detail ?? "" });
    }
  }
  return out;
}

export type Scoreboard = { season: number; week: Week | null; weeks: Week[]; games: Game[]; byes: string[]; starts: number[] };

// The current week's games, or those of the week with this key.
export async function scoreboard(weekKey?: string): Promise<Scoreboard> {
  const [type, n] = weekKey?.split("-") ?? [];
  const data = await getJson(`${BASE}/scoreboard${weekKey ? `?seasontype=${type}&week=${n}` : ""}`);
  const weeks = listWeeks(data);
  const key = `${data?.season?.type}-${data?.week?.number}`;
  // The preseason isn't in the list, so it gets a plain label.
  const week = weeks.find((w) => w.key === key) ?? (data?.week?.number ? { key, label: `Week ${data.week.number}`, dates: "" } : null);
  const starts: number[] = [];
  const games: Game[] = (data?.events ?? []).map((ev: any) => {
    const comp = ev.competitions?.[0] ?? {};
    const side = (homeAway: string) => {
      const c = (comp.competitors ?? []).find((x: any) => x.homeAway === homeAway) ?? {};
      return {
        abbr: c.team?.abbreviation ?? "?",
        score: c.score ?? "",
        record: c.records?.[0]?.summary ?? "",
      };
    };
    const state = (ev.status?.type?.state ?? "pre") as GameState;
    if (state === "pre" && ev.date) starts.push(Date.parse(ev.date));

    // Only upcoming games: once a game starts, odds here would be live ones.
    const line = state === "pre" ? comp.odds?.find((o: any) => o?.details) : undefined;
    const odds: Odds | undefined = line && {
      line: line.details,
      total: line.overUnder != null ? String(line.overUnder) : "",
      awayMl: moneyline(line.moneyline?.away?.close?.odds),
      homeMl: moneyline(line.moneyline?.home?.close?.odds),
    };
    return {
      id: String(ev.id),
      state,
      detail: ev.status?.type?.shortDetail ?? "",
      ...kickoff(ev.date, comp.timeValid !== false),
      home: side("home"),
      away: side("away"),
      situation: state === "in" ? comp.situation?.downDistanceText ?? "" : "",
      tv: comp.broadcast ?? "",
      stats: [],
      odds,
    };
  });
  const byes = (data?.week?.teamsOnBye ?? []).map((t: any) => t.abbreviation).filter(Boolean);
  return { season: data?.season?.year, week, weeks, games, byes, starts };
}

// The last line before kickoff, for a game that has started or finished. ESPN lists
// in-game odds as a separate "Live Odds" provider, which is skipped.
export async function closingOdds(gameId: string): Promise<Odds | undefined> {
  const data = await getJson(`${CORE}/events/${gameId}/competitions/${gameId}/odds`);
  const o = (data?.items ?? []).find((i: any) => i.details && !/live/i.test(i.provider?.name ?? ""));
  if (!o) return undefined;
  return {
    line: o.details,
    total: o.overUnder != null ? String(o.overUnder) : "",
    awayMl: moneyline(o.awayTeamOdds?.moneyLine),
    homeMl: moneyline(o.homeTeamOdds?.moneyLine),
  };
}

// Yards for each team. Team passing is net of sacks, which is how the NFL counts it,
// so it can be lower than the quarterback's own total.
const STATS = [
  { label: "Passing", team: "netPassingYards", player: "passingYards" },
  { label: "Rushing", team: "rushingYards", player: "rushingYards" },
  { label: "Receiving", team: "receivingYards", player: "receivingYards" },
];

async function seasonTotals(teamId: string): Promise<Map<string, string>> {
  const data = await getJson(`${BASE}/teams/${teamId}/statistics`);
  const out = new Map<string, string>();
  for (const cat of data?.results?.stats?.categories ?? [])
    for (const s of cat.stats ?? []) out.set(s.name, String(s.displayValue ?? ""));
  return out;
}

// Both teams' passing, rushing and receiving yards, with each team's top player:
// from the game itself, or for the season so far if it hasn't started.
export async function matchup(game: Game): Promise<StatLine[]> {
  const data = await getJson(`${BASE}/summary?event=${game.id}`);
  const of = (list: any[] | undefined, abbr: string) => (list ?? []).find((x) => x.team?.abbreviation === abbr);

  const side = async (abbr: string): Promise<SideStat[]> => {
    const box = of(data?.boxscore?.teams, abbr);
    let totals: Map<string, string>;
    if (game.state === "pre") {
      totals = box?.team?.id ? await seasonTotals(box.team.id) : new Map();
    } else {
      totals = new Map((box?.statistics ?? []).map((s: any) => [s.name, String(s.displayValue ?? "")]));
      // Team receiving is only in the players' table.
      const rec = of(data?.boxscore?.players, abbr)?.statistics?.find((s: any) => s.name === "receiving");
      totals.set("receivingYards", rec?.totals?.[rec.labels?.indexOf("YDS")] ?? "");
    }
    const leaders: any[] = of(data?.leaders, abbr)?.leaders ?? [];
    return STATS.map((s) => {
      const top = leaders.find((l) => l.name === s.player)?.leaders?.[0];
      return {
        total: totals.get(s.team) ?? "",
        player: top?.athlete?.shortName ?? top?.athlete?.displayName ?? "",
        text: String(top?.displayValue ?? ""),
      };
    });
  };

  const [away, home] = await Promise.all([side(game.away.abbr), side(game.home.abbr)]);
  return STATS.map((s, i) => ({ label: s.label, away: away[i], home: home[i] })).filter(
    (s) => s.away.total || s.home.total || s.away.player || s.home.player,
  );
}

export async function leaders(): Promise<Leader[]> {
  const data = await getJson(LEADERS_URL);
  const cats: any[] = data?.leaders?.categories ?? [];
  const out: Leader[] = [];
  for (const cat of cats) {
    (cat.leaders ?? []).forEach((l: any, i: number) => {
      out.push({
        category: cat.displayName,
        player: l.athlete?.shortName ?? l.athlete?.displayName ?? "?",
        teamAbbr: l.team?.abbreviation ?? "",
        value: l.displayValue ?? String(l.value ?? ""),
        rank: i + 1,
      });
    });
  }
  return out;
}

// ---------- season odds ----------

// The season-long bets to show, by ESPN's name for them, besides the division winners.
// Left out: Coach of the Year and Offensive Rookie, whose favorites ESPN doesn't list.
const ODDS_LISTS: { market: string; key: string; title: string }[] = [
  { market: "Super Bowl Winner", key: "superbowl", title: "Super Bowl" },
  { market: "AFC Champion", key: "afc", title: "AFC champion" },
  { market: "NFC Champion", key: "nfc", title: "NFC champion" },
  { market: "NFL - To Make the Playoffs", key: "playoffs", title: "Make the playoffs" },
  { market: "NFL - Team To Win Most Games (reg. season)", key: "record", title: "Best record" },
  { market: "Regular Season MVP", key: "mvp", title: "MVP" },
  { market: "Offensive Player of the Year", key: "opoy", title: "Offensive player" },
  { market: "Defensive Player of the Year", key: "dpoy", title: "Defensive player" },
  { market: "Defensive Rookie of the Year", key: "droy", title: "Defensive rookie" },
  { market: "Comeback Player of the Year", key: "comeback", title: "Comeback player" },
  { market: "Most Regular Season Passing Yards", key: "passing", title: "Most passing yards" },
  { market: "Most Regular Season Receiving Yards", key: "receiving", title: "Most receiving yards" },
];
const PLAYERS_PER_LIST = 10;

// The chance a moneyline stands for: "-150" is 60%, "+400" is 20%.
const chance = (odds: string) => {
  const n = Number(odds);
  return n < 0 ? -n / (100 - n) : 100 / (100 + n);
};

const idIn = (ref: string | undefined, kind: "teams" | "athletes") => ref?.match(new RegExp(`/${kind}/(\\d+)`))?.[1] ?? "";

// Player names come one request at a time, so they are kept for good.
const players = new Map<string, { name: string; teamId: string }>();
async function loadPlayers(season: number, ids: string[]): Promise<void> {
  const todo = [...new Set(ids)].filter((id) => !players.has(id));
  const worker = async () => {
    for (let id = todo.shift(); id; id = todo.shift()) {
      const p = await getJson(`${CORE}/seasons/${season}/athletes/${id}`);
      players.set(id, { name: p.shortName ?? p.displayName ?? "?", teamId: idIn(p.team?.$ref, "teams") });
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
}

export async function seasonOdds(season: number, teams: Team[]): Promise<Omit<SeasonOdds, "updatedText">> {
  const [futures, standings] = await Promise.all([
    getJson(`${CORE}/seasons/${season}/futures?limit=200`),
    getJson(STANDINGS_URL),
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
      .filter((l: any) => l.odds && (l.teamId || l.playerId))
      .sort((a: any, b: any) => chance(b.odds) - chance(a.odds));
  };
  // All chances in a bet with one winner add up to 100% plus the sportsbook's cut. Well
  // under that means the favorite is missing.
  const isPartial = (l: { odds: string }[]) => l.reduce((sum, x) => sum + chance(x.odds), 0) < 0.9;

  const found = ODDS_LISTS.map((m) => ({ ...m, all: lines(m.market) })).filter((m) => m.all.length);
  const shown = found.map((m) => ({ ...m, top: m.all.filter((l, i) => l.teamId || i < PLAYERS_PER_LIST) }));
  await loadPlayers(season, shown.flatMap((m) => m.top.map((l) => l.playerId)).filter(Boolean));
  const entry = (l: { teamId: string; playerId: string; odds: string }): OddsEntry => {
    const p = players.get(l.playerId);
    return p ? { abbr: abbrOf(p.teamId), player: p.name, odds: l.odds } : { abbr: abbrOf(l.teamId), odds: l.odds };
  };
  const lists: OddsList[] = shown.map((m) => ({
    key: m.key,
    title: m.title,
    entries: m.top.map(entry),
    partial: m.key !== "playoffs" && isPartial(m.all), // many teams make the playoffs
  }));

  const settled: SeasonOdds["settled"] = {};
  const divisions: DivisionOdds[] = (standings?.children ?? []).flatMap((conf: any) =>
    (conf.children ?? []).map((d: any) => {
      const rows = (d.standings?.entries ?? []).map((e: any) => {
        const stat = (name: string) => (e.stats ?? []).find((s: any) => s.name === name);
        return { abbr: abbrOf(String(e.team?.id)), seed: Number(stat("playoffSeed")?.value ?? 99), mark: stat("clincher")?.displayValue ?? "" };
      });
      // ESPN's marks: z or * = won the division, x or y = in the playoffs, e = out of them.
      for (const r of rows) {
        if (/[z*]/.test(r.mark)) settled[r.abbr] = "division";
        else if (/[xy]/.test(r.mark)) settled[r.abbr] = "playoffs";
        else if (r.mark === "e") settled[r.abbr] = "out";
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

  const source = futures?.items?.[0]?.futures?.[0]?.provider?.name ?? "";
  return { source, divisions, lists, settled };
}
