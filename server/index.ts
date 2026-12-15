// PC side of NFL Desk. Runs inside the DeskThing desktop app on Windows.
// It fetches NFL data from ESPN (see espn.ts), and pushes it to the Car Thing screen.
import { readFileSync } from "node:fs";
import { DeskThing } from "@deskthing/server";
import { DESKTHING_EVENTS } from "@deskthing/types";
import { Game, GameState, MSG, NflState, Odds, StatLine } from "../shared/nfl";
import { startLinking, stopLinking } from "./carthing";
import * as espn from "./espn";

const LIVE_POLL_MS = 30_000; // a game is in progress
const SOON_POLL_MS = 60_000; // a game starts within 15 minutes
const IDLE_POLL_MS = 10 * 60_000; // nothing happening
const LEADERS_EVERY_MS = 30 * 60_000;
const TEAMS_EVERY_MS = 24 * 60 * 60_000;
const MATCHUP_EVERY_MS = 30 * 60_000; // team totals when the game isn't live
const SEASON_ODDS_EVERY_MS = 30 * 60_000;
const SEASON_ODDS_RETRY_MS = 5 * 60_000;
const FAVORITES_RETRY_MS = 2_000;
const PICKED_WEEK_MS = 30 * 60_000; // go back to the current week after this long without input

const state: NflState = {
  session: 0,
  weeks: [],
  week: null,
  currentWeek: "",
  updatedAt: "",
  updatedText: "",
  teams: [],
  games: [],
  byes: [],
  leaders: [],
  favorites: [],
  favoritesReady: false,
};

let lastLeadersFetch = 0;
let lastTeamsFetch = 0;
let nextSeasonOdds = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let running = false;
let loopId = 0; // only the newest poll loop keeps going
let pickedWeek: string | null = null; // null = follow the current week
let lastInput = 0; // when someone last used the screen with a week picked

// Things ESPN's scoreboard doesn't include, kept by game id between polls.
const oddsById = new Map<string, { odds?: Odds; closing: boolean }>();
const matchupById = new Map<string, { stats: StatLine[]; state: GameState; at: number }>();

// ---------- sending + favorites ----------

function sendState() {
  DeskThing.send({ type: MSG.STATE, payload: state } as any);
}

// Where DeskThing keeps what this app saved. This file runs from <its data>/apps/nfldesk/server.
const SAVED_FILE = new URL("../../../data/nfldesk.json", import.meta.url);

function nothingSaved(): boolean {
  try {
    return !Array.isArray(JSON.parse(readFileSync(SAVED_FILE, "utf8"))?.data?.favorites);
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT"; // no file yet: a new install
  }
}

// getData() gives up after 500 ms and returns null. Either DeskThing is still busy starting
// the app, or nothing is saved yet, which it doesn't answer at all. Only keep asking if there
// are saved picks: treating those as "no favorites" would open the team picker and could
// overwrite them with an empty list.
async function loadFavorites(): Promise<void> {
  const saved = (await DeskThing.getData()) as any;
  if (!running || state.favoritesReady) return;
  if (saved === null && !nothingSaved()) {
    setTimeout(async () => {
      await loadFavorites();
      if (state.favoritesReady) forceRefresh(); // polling began without them, so get their totals now
    }, FAVORITES_RETRY_MS);
    return;
  }
  const favs = saved?.favorites;
  state.favorites = Array.isArray(favs) ? favs.filter((f) => typeof f === "string") : [];
  state.favoritesReady = true;
  if (state.teams.length) sendState();
}

function saveFavorites(favs: unknown) {
  if (!Array.isArray(favs) || !state.favoritesReady) return;
  const valid = new Set(state.teams.map((t) => t.abbr));
  // Before the team list has loaded, accept any short string; afterwards, only real teams.
  state.favorites = favs
    .filter((f): f is string => typeof f === "string" && f.length <= 4)
    .filter((f) => valid.size === 0 || valid.has(f));
  DeskThing.saveData({ favorites: state.favorites } as any);
  sendState();
  forceRefresh(); // get totals for newly picked teams
}

function pickWeek(key: unknown) {
  if (key !== state.currentWeek && !state.weeks.some((w) => w.key === key)) return;
  pickedWeek = key === state.currentWeek ? null : (key as string);
  lastInput = Date.now();
  forceRefresh();
}

// ---------- odds and team totals ----------
// The games shown as a full panel: each favorite team's, or with no favorites the one
// the screen falls back to (live first, then upcoming).
function followedGames(games: Game[]): Game[] {
  if (state.favorites.length)
    return games.filter((g) => state.favorites.includes(g.home.abbr) || state.favorites.includes(g.away.abbr));
  const first = games.find((g) => g.state === "in") ?? games.find((g) => g.state === "pre") ?? games[0];
  return first ? [first] : [];
}

// Fill in what we already have for these games.
function applyExtras(games: Game[]) {
  for (const g of games) {
    g.odds = g.odds ?? oddsById.get(g.id)?.odds;
    if (g.state === "pre") oddsById.set(g.id, { odds: g.odds, closing: false });
    const m = matchupById.get(g.id);
    // Season totals from before kickoff must not pass for the game's own numbers.
    g.stats = m && (m.state === "pre") === (g.state === "pre") ? m.stats : [];
  }
}

// Fetch what's missing or old. A failure here only leaves that detail out until the next poll.
async function fetchExtras(games: Game[]): Promise<void> {
  const attempt = async (what: string, g: Game, job: () => Promise<void>) => {
    try {
      await job();
    } catch (err) {
      console.error(`[NFL Desk] ${what} failed for ${g.away.abbr} @ ${g.home.abbr}:`, err);
    }
  };
  const totals = async () => {
    for (const g of followedGames(games)) {
      const m = matchupById.get(g.id);
      if (m && m.state === g.state && g.state !== "in" && Date.now() - m.at < MATCHUP_EVERY_MS) continue;
      await attempt("team totals", g, async () => {
        matchupById.set(g.id, { stats: await espn.matchup(g), state: g.state, at: Date.now() });
      });
    }
  };
  const odds = async () => {
    for (const g of games) {
      // Once a game is over, ask one last time for the official closing line.
      const known = oddsById.get(g.id);
      if (g.state === "pre" || (known && (known.closing || g.state === "in"))) continue;
      await attempt("odds", g, async () => {
        oddsById.set(g.id, { odds: (await espn.closingOdds(g.id)) ?? known?.odds, closing: g.state === "post" });
      });
    }
  };
  await Promise.all([totals(), odds()]);
}

// Runs beside the scores, which don't wait for it. If it fails, the last odds stay.
async function refreshSeasonOdds(season: number): Promise<void> {
  const now = Date.now();
  if (now < nextSeasonOdds) return;
  nextSeasonOdds = now + SEASON_ODDS_RETRY_MS; // until it has worked, which also stops a second one starting
  try {
    state.seasonOdds = { ...(await espn.seasonOdds(season, state.teams)), updatedText: clockText() };
    nextSeasonOdds = now + SEASON_ODDS_EVERY_MS;
    sendState();
  } catch (err) {
    console.error("[NFL Desk] season odds failed:", err);
  }
}

// ---------- polling ----------

const clockText = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });

// `id` is the poll loop this belongs to. If another loop has taken over by the time ESPN
// answers (a different week was picked), the answer is dropped.
async function refresh(id: number): Promise<number> {
  const now = Date.now();
  if (pickedWeek && now - lastInput >= PICKED_WEEK_MS) pickedWeek = null;
  const picked = pickedWeek;
  try {
    if (now - lastTeamsFetch > TEAMS_EVERY_MS || state.teams.length === 0) {
      state.teams = await espn.teams();
      lastTeamsFetch = now;
    }
    if (now - lastLeadersFetch > LEADERS_EVERY_MS) {
      state.leaders = await espn.leaders();
      lastLeadersFetch = now;
    }
    const sb = await espn.scoreboard(picked ?? undefined);
    if (id !== loopId) return 0;
    applyExtras(sb.games);
    state.weeks = sb.weeks;
    state.week = sb.week;
    if (!picked) state.currentWeek = sb.week?.key ?? "";
    state.games = sb.games;
    state.byes = sb.byes;
    state.updatedAt = new Date().toISOString();
    state.updatedText = clockText();
    state.error = undefined;
    sendState(); // scores right away, then again with the odds and team totals
    void refreshSeasonOdds(sb.season);
    await fetchExtras(sb.games);
    if (id !== loopId) return 0;
    applyExtras(sb.games);
    sendState();

    if (sb.games.some((g) => g.state === "in")) return LIVE_POLL_MS;
    if (sb.starts.some((t) => t - now < 15 * 60_000 && t - now > -60 * 60_000)) return SOON_POLL_MS;
    // Wake up in time to go back to the current week.
    return picked ? Math.min(IDLE_POLL_MS, Math.max(1_000, lastInput + PICKED_WEEK_MS - Date.now())) : IDLE_POLL_MS;
  } catch (err) {
    if (id !== loopId) return 0;
    // Keep showing the last good data, with a note, and retry in a minute.
    state.error = "Couldn't reach ESPN. Retrying.";
    console.error("[NFL Desk] refresh failed:", err);
    sendState();
    return SOON_POLL_MS;
  }
}

async function pollLoop(id: number) {
  const next = await refresh(id);
  if (running && id === loopId) pollTimer = setTimeout(() => pollLoop(id), next);
}

// Poll now and carry on from there. Replaces the loop that was running, if any.
function forceRefresh() {
  if (!running) return;
  if (pollTimer) clearTimeout(pollTimer);
  pollLoop(++loopId);
}

// ---------- lifecycle ----------

const start = async () => {
  console.log("[NFL Desk] started");
  running = true;
  startLinking();
  state.session = Date.now();
  state.favoritesReady = false;
  pickedWeek = null;
  await loadFavorites();
  forceRefresh();
};

const stop = async () => {
  running = false;
  stopLinking();
  if (pollTimer) clearTimeout(pollTimer);
  pollTimer = null;
  console.log("[NFL Desk] stopped");
  // Close this copy ourselves (it runs in its own thread, so only NFL Desk exits).
  // During an update DeskThing otherwise ends it after the new copy has started, and
  // then drops the new copy from its list, which leaves the screen without data.
  setTimeout(() => process.exit(0), 50);
};

// Client asks for the current state (e.g. when the screen opens the app).
DeskThing.on(MSG.GET as any, (data: any) => {
  if (data?.request === "state") sendState();
});

// Client changed favorites or the week, or is being used while a week is picked.
DeskThing.on(MSG.SET as any, (data: any) => {
  if (data?.request === "favorites") saveFavorites(data.payload);
  if (data?.request === "week") pickWeek(data.payload);
  if (data?.request === "active") lastInput = Date.now();
});

DeskThing.on(MSG.REFRESH as any, () => forceRefresh());

DeskThing.on(DESKTHING_EVENTS.START, start);
DeskThing.on(DESKTHING_EVENTS.STOP, stop);
