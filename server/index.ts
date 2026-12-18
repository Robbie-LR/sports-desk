// PC side of Sports Desk. Runs inside the DeskThing desktop app on Windows.
// One Feed per league fetches its data from ESPN. This file decides what is open: one league,
// or All my teams, for which the feeds of all leagues with picked teams run together. It also
// keeps the picked teams and settings, and sends everything to the Car Thing screen.
import { DeskThing } from "@deskthing/server";
import { DESKTHING_EVENTS } from "@deskthing/types";
import { type AlertKind, type AllState, type DeskState, type LeagueInfo, MSG } from "../shared/types";
import { ALL, allInfo, allTeams } from "./all";
import { Alerts } from "./alerts";
import { startLinking, stopLinking } from "./carthing";
import { leagueLogo } from "./espn";
import { Feed } from "./feed";
import type { League } from "./league";
import { LEAGUES } from "./leagues";
import { readSaved } from "./saved";
import { type AlertGames, pollRates, publishSettings, readSettings } from "./settings";

const RETRY_MS = 2_000; // while DeskThing is too busy to answer

let running = false;
let session = 0;
let settings = readSettings(null);
let picks: Record<string, string[]> = {}; // team abbreviations by league
let picksReady = false;

const feeds = new Map(
  LEAGUES.map((l): [string, Feed] => [
    l.key,
    new Feed(l, () => picks[l.key] ?? [], () => (open === ALL || open === l.key) && sendState(), () => pollRates(settings)),
  ]),
);
// Each league's alerts, whatever is open. See alerts.ts.
const watcher = (key: string, games: () => AlertGames, moments: () => AlertKind[]) =>
  new Alerts(LEAGUES.find((l) => l.key === key)!, () => picks[key] ?? [], games, moments, () => settings, () => session, () => pollRates(settings).live);
const alerts = [
  watcher("nfl", () => settings.alertGames, () => settings.alertMoments),
  watcher("college-football", () => settings.alertCollege, () => settings.alertMoments),
  watcher("nhl", () => settings.alertNhl, () => settings.alertNhlMoments),
  watcher("nba", () => settings.alertNba, () => settings.alertNbaMoments),
  watcher("mens-college-basketball", () => settings.alertCollegeHoops, () => settings.alertNbaMoments),
  watcher("mlb", () => settings.alertMlb, () => settings.alertMlbMoments),
];

let open = settings.firstLeague; // a league's key, or ALL
let switched = false; // true once something else was chosen on the Car Thing

// The feeds behind what is open.
const openFeeds = () => [...feeds.values()].filter((f) => (open === ALL ? picks[f.league.key]?.length : f.league.key === open));
const startFeeds = () => openFeeds().forEach((f) => f.start(open === ALL));

// ---------- sending ----------

const info = (l: League): LeagueInfo => ({ key: l.key, name: l.name, short: l.short ?? l.name, logo: leagueLogo(l), national: !!l.group, ...l.schedule.words });

function sendState() {
  const common = { session, leagues: [allInfo, ...LEAGUES.map(info)], scroll: settings.scroll, cardColors: settings.cardColors, favoritesReady: picksReady };
  const feed = feeds.get(open);
  const state: DeskState | AllState = feed
    ? { ...feed.state, ...common, league: info(feed.league), favorites: picks[open] ?? [] }
    : {
        ...allTeams(openFeeds(), picks),
        ...common,
        league: allInfo,
        picked: Object.fromEntries(Object.entries(picks).map(([league, teams]) => [league, teams.length])),
      };
  DeskThing.send({ type: MSG.STATE, payload: state } as any);
}

function openLeague(key: unknown) {
  if (key !== open && (key === ALL || feeds.has(key as string))) {
    feeds.forEach((f) => f.stop());
    open = key as string;
    if (running) startFeeds();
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
  let data = (await DeskThing.getData()) as any;
  if (!running || picksReady) return;
  const saved = data === null || !(data?.picks || data?.favorites) ? readSaved() : undefined;
  if (saved?.from === "nfldesk") {
    // First start under the new id: take the old app's teams and save them as this app's.
    console.log("[Sports Desk] copying the teams saved by the old nfldesk app");
    data = saved.data;
    DeskThing.saveData({ picks: data?.picks ?? { nfl: data?.favorites } } as any);
  } else if (data === null) {
    if (!saved || saved.data?.picks || saved.data?.favorites) {
      setTimeout(async () => {
        await loadPicks();
        if (picksReady) startFeeds(); // polling began without them, so get their totals now
      }, RETRY_MS);
      return;
    }
  }
  // Before there were other leagues, NFL Desk saved its teams as "favorites".
  const all = data?.picks ?? { nfl: data?.favorites };
  picks = Object.fromEntries(Object.entries(all).map(([league, teams]) => [league, strings(teams)]));
  picksReady = true;
  if (open === ALL || feeds.get(open)!.state.teams.length) sendState();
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
  feed.favoritesChanged(); // the standings again, for the new favorites' playoff races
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
  else if (settings.scroll !== before.scroll || settings.cardColors !== before.cardColors) sendState();
  // Start over with the new wait. Feeds that aren't running ignore this.
  if (settings.liveEvery !== before.liveEvery || settings.idleEvery !== before.idleEvery) feeds.forEach((f) => f.refreshNow());
  // Which games, which moments, or the rate: check again with them now. Style and length go
  // with each alert, so they need nothing.
  if (
    settings.alertGames !== before.alertGames ||
    settings.alertCollege !== before.alertCollege ||
    settings.alertNhl !== before.alertNhl ||
    settings.alertNhlMoments.join() !== before.alertNhlMoments.join() ||
    settings.alertNba !== before.alertNba ||
    settings.alertCollegeHoops !== before.alertCollegeHoops ||
    settings.alertNbaMoments.join() !== before.alertNbaMoments.join() ||
    settings.alertMlb !== before.alertMlb ||
    settings.alertMlbMoments.join() !== before.alertMlbMoments.join() ||
    settings.alertMoments.join() !== before.alertMoments.join() ||
    settings.liveEvery !== before.liveEvery
  )
    alerts.forEach((a) => a.restart());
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
  startFeeds();
  alerts.forEach((a) => a.start());
};

const stop = async () => {
  running = false;
  stopLinking();
  feeds.forEach((f) => f.stop());
  alerts.forEach((a) => a.stop());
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
  if (data?.request === "period") feeds.get(open)?.pickPeriod(data.payload);
  if (data?.request === "active") feeds.get(open)?.inUse();
});

DeskThing.on(DESKTHING_EVENTS.SETTINGS, (data: any) => {
  if (data?.payload) applySettings(data.payload);
});

DeskThing.on(DESKTHING_EVENTS.START, start);
DeskThing.on(DESKTHING_EVENTS.STOP, stop);
