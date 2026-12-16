// PC side of Sports Desk. Runs inside the DeskThing desktop app on Windows.
// One Feed per league fetches its data from ESPN. This file decides which league is open,
// keeps the picked teams and settings, and sends everything to the Car Thing screen.
import { DeskThing } from "@deskthing/server";
import { DESKTHING_EVENTS } from "@deskthing/types";
import { type DeskState, type LeagueInfo, MSG } from "../shared/types";
import { startLinking, stopLinking } from "./carthing";
import { leagueLogo } from "./espn";
import { Feed } from "./feed";
import type { League } from "./league";
import { LEAGUES } from "./leagues";
import { readSaved } from "./saved";
import { publishSettings, readSettings } from "./settings";

const RETRY_MS = 2_000; // while DeskThing is too busy to answer

let running = false;
let session = 0;
let settings = readSettings(null);
let picks: Record<string, string[]> = {}; // team abbreviations by league
let picksReady = false;

const feeds = new Map(
  LEAGUES.map((l): [string, Feed] => [l.key, new Feed(l, () => picks[l.key] ?? [], () => l.key === active.league.key && sendState())]),
);
let active = feeds.get(settings.firstLeague)!;
let switched = false; // true once another league was chosen on the Car Thing

// ---------- sending ----------

const info = (l: League): LeagueInfo => ({ key: l.key, name: l.name, logo: leagueLogo(l), national: !!l.group, ...l.schedule.words });

function sendState() {
  const state: DeskState = {
    ...active.state,
    session,
    league: info(active.league),
    leagues: LEAGUES.map(info),
    scroll: settings.scroll,
    favorites: picks[active.league.key] ?? [],
    favoritesReady: picksReady,
  };
  DeskThing.send({ type: MSG.STATE, payload: state } as any);
}

function openLeague(key: unknown) {
  const next = feeds.get(key as string);
  if (next && next !== active) {
    active.stop();
    active = next;
    if (running) active.start();
  }
  sendState(); // what it had last time, or "loading"
}

// ---------- picked teams ----------

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

// getData() gives up after 500 ms and returns null. Either DeskThing is still busy starting
// the app, or nothing is saved yet, which it doesn't answer at all. Only keep asking if there
// are saved picks: treating those as "no favorites" would open the team picker and could
// overwrite them with an empty list.
async function loadPicks(): Promise<void> {
  const data = (await DeskThing.getData()) as any;
  if (!running || picksReady) return;
  if (data === null) {
    const saved = readSaved();
    if (!saved || saved.data?.picks || saved.data?.favorites) {
      setTimeout(async () => {
        await loadPicks();
        if (picksReady) active.refreshNow(); // polling began without them, so get their totals now
      }, RETRY_MS);
      return;
    }
  }
  // Before there were other leagues, NFL Desk saved its teams as "favorites".
  const all = data?.picks ?? { nfl: data?.favorites };
  picks = Object.fromEntries(Object.entries(all).map(([league, teams]) => [league, strings(teams)]));
  picksReady = true;
  if (active.state.teams.length) sendState();
}

function savePicks(payload: any) {
  const feed = feeds.get(payload?.league);
  if (!feed || !Array.isArray(payload.teams) || !picksReady) return;
  const valid = new Set(feed.state.teams.map((t) => t.abbr));
  // Before the team list has loaded, accept any short string; afterwards, only real teams.
  const teams = strings(payload.teams).filter((abbr) => (valid.size ? valid.has(abbr) : abbr.length <= 4));
  picks = { ...picks, [feed.league.key]: teams };
  DeskThing.saveData({ picks } as any);
  sendState();
  feed.refreshNow(); // get totals for newly picked teams
}

// ---------- settings ----------

// The file has them right away. If it can't be read, DeskThing is writing it at this moment.
function loadSettings() {
  const saved = readSaved();
  if (!saved) {
    setTimeout(() => running && loadSettings(), RETRY_MS);
    return;
  }
  applySettings(saved.settings);
  publishSettings(settings);
}

function applySettings(saved: unknown) {
  const before = settings;
  settings = readSettings(saved);
  if (settings.firstLeague !== before.firstLeague && !switched) openLeague(settings.firstLeague);
  else if (settings.scroll !== before.scroll) sendState();
}

// ---------- lifecycle ----------

const start = async () => {
  console.log("[Sports Desk] started");
  running = true;
  startLinking();
  session = Date.now();
  picksReady = false;
  switched = false;
  loadSettings();
  await loadPicks();
  active.start();
};

const stop = async () => {
  running = false;
  stopLinking();
  active.stop();
  console.log("[Sports Desk] stopped");
  // Close this copy ourselves (it runs in its own thread, so only Sports Desk exits).
  // During an update DeskThing otherwise ends it after the new copy has started, and
  // then drops the new copy from its list, which leaves the screen without data.
  setTimeout(() => process.exit(0), 50);
};

DeskThing.on(MSG.GET as any, (data: any) => {
  if (data?.request === "state") sendState();
  // The app was opened on the Car Thing.
  if (data?.request === "open") {
    switched = false;
    openLeague(settings.firstLeague);
  }
});

DeskThing.on(MSG.SET as any, (data: any) => {
  if (data?.request === "league") {
    switched = true;
    openLeague(data.payload);
  }
  if (data?.request === "favorites") savePicks(data.payload);
  if (data?.request === "period") active.pickPeriod(data.payload);
  if (data?.request === "active") active.inUse();
});

DeskThing.on(DESKTHING_EVENTS.SETTINGS, (data: any) => {
  if (data?.payload) applySettings(data.payload);
});

DeskThing.on(DESKTHING_EVENTS.START, start);
DeskThing.on(DESKTHING_EVENTS.STOP, stop);
