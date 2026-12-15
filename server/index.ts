// PC side of NFL Desk. Runs inside the DeskThing desktop app on Windows.
// It fetches NFL data from ESPN, trims it, and pushes it to the Car Thing screen.
//
// Data source: ESPN's public site API. It is free and keyless but UNOFFICIAL and
// undocumented, so all ESPN-specific parsing lives in the `espn` helpers below.
import { DeskThing } from "@deskthing/server";
import { DESKTHING_EVENTS } from "@deskthing/types";
import { Game, GameState, Leader, MSG, NflState, Team } from "../shared/nfl";

const BASE = "https://site.api.espn.com/apis/site/v2/sports/football/nfl";
const LEADERS_URL =
  "https://site.web.api.espn.com/apis/site/v3/sports/football/nfl/leaders?seasontype=2&limit=5";

const LIVE_POLL_MS = 30_000; // a game is in progress
const SOON_POLL_MS = 60_000; // a game starts within 15 minutes
const IDLE_POLL_MS = 10 * 60_000; // nothing happening
const LEADERS_EVERY_MS = 30 * 60_000;
const TEAMS_EVERY_MS = 24 * 60 * 60_000;

const state: NflState = {
  week: null,
  updatedAt: "",
  teams: [],
  games: [],
  leaders: [],
  favorites: [],
};

let lastLeadersFetch = 0;
let lastTeamsFetch = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let running = false;

// ---------- ESPN helpers ----------

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { "User-Agent": "NFL-Desk-DeskThing-App" } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

const espn = {
  async teams(): Promise<Team[]> {
    const data = await getJson(`${BASE}/teams`);
    const list: any[] = data?.sports?.[0]?.leagues?.[0]?.teams ?? [];
    return list
      .map(({ team: t }) => ({
        id: String(t.id),
        abbr: t.abbreviation,
        name: t.displayName,
        short: t.shortDisplayName ?? t.name,
        color: t.color ?? "444444",
        logo: t.logos?.[0]?.href ?? "",
      }))
      .sort((a, b) => a.abbr.localeCompare(b.abbr));
  },

  async scoreboard(): Promise<{ week: number | null; games: Game[]; starts: number[] }> {
    const data = await getJson(`${BASE}/scoreboard`);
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
      return {
        id: String(ev.id),
        state,
        detail: ev.status?.type?.shortDetail ?? "",
        home: side("home"),
        away: side("away"),
      };
    });
    return { week: data?.week?.number ?? null, games, starts };
  },

  async leaders(): Promise<Leader[]> {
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
  },
};

// ---------- sending + favorites ----------

function sendState() {
  DeskThing.send({ type: MSG.STATE, payload: state } as any);
}

async function loadFavorites() {
  const saved = (await DeskThing.getData()) as any;
  const favs = saved?.favorites;
  state.favorites = Array.isArray(favs) ? favs.filter((f) => typeof f === "string") : [];
}

function saveFavorites(favs: unknown) {
  if (!Array.isArray(favs)) return;
  const valid = new Set(state.teams.map((t) => t.abbr));
  // Before the team list has loaded, accept any short string; afterwards, only real teams.
  state.favorites = favs
    .filter((f): f is string => typeof f === "string" && f.length <= 4)
    .filter((f) => valid.size === 0 || valid.has(f));
  DeskThing.saveData({ favorites: state.favorites } as any);
  sendState();
}

// ---------- polling ----------

async function refresh(): Promise<number> {
  const now = Date.now();
  try {
    if (now - lastTeamsFetch > TEAMS_EVERY_MS || state.teams.length === 0) {
      state.teams = await espn.teams();
      lastTeamsFetch = now;
    }
    if (now - lastLeadersFetch > LEADERS_EVERY_MS) {
      state.leaders = await espn.leaders();
      lastLeadersFetch = now;
    }
    const sb = await espn.scoreboard();
    state.week = sb.week;
    state.games = sb.games;
    state.updatedAt = new Date().toISOString();
    state.error = undefined;
    sendState();

    if (sb.games.some((g) => g.state === "in")) return LIVE_POLL_MS;
    if (sb.starts.some((t) => t - now < 15 * 60_000 && t - now > -60 * 60_000)) return SOON_POLL_MS;
    return IDLE_POLL_MS;
  } catch (err) {
    // Keep showing the last good data, with a note, and retry in a minute.
    state.error = "Couldn't reach ESPN. Retrying.";
    console.error("[NFL Desk] refresh failed:", err);
    sendState();
    return SOON_POLL_MS;
  }
}

async function pollLoop() {
  if (!running) return;
  const next = await refresh();
  if (running) pollTimer = setTimeout(pollLoop, next);
}

function forceRefresh() {
  if (pollTimer) clearTimeout(pollTimer);
  pollLoop();
}

// ---------- lifecycle ----------

const start = async () => {
  console.log("[NFL Desk] started");
  running = true;
  await loadFavorites();
  pollLoop();
};

const stop = async () => {
  running = false;
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  console.log("[NFL Desk] stopped");
};

// Client asks for the current state (e.g. when the screen opens the app).
DeskThing.on(MSG.GET as any, (data: any) => {
  if (data?.request === "state") sendState();
});

// Client changed favorites in the team picker.
DeskThing.on(MSG.SET as any, (data: any) => {
  if (data?.request === "favorites") saveFavorites(data.payload);
});

DeskThing.on(MSG.REFRESH as any, () => forceRefresh());

DeskThing.on(DESKTHING_EVENTS.START, start);
DeskThing.on(DESKTHING_EVENTS.STOP, stop);
