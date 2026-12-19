// Sports Desk service: the app's ESPN data without DeskThing, for Home Assistant and any other
// screen. A first, basic port: college football only. Each followed team gets a sensor-shaped
// JSON answer in Team Tracker's format (https://github.com/vasqued2/ha-teamtracker): a state,
// PRE, IN, POST or NOT_FOUND, and the game's details as attributes, seen from that team's side.
//
//   node service/dist/sportsdesk-service.mjs            (after `npm run service:build`)
//
// Settings, from the environment:
//   SPORTSDESK_TEAMS   team abbreviations, comma separated (default IU)
//   SPORTSDESK_PORT    the HTTP port (default 8892)
//
// Answers:
//   GET /api/teams           every followed team's sensor
//   GET /api/teams/IU        one team's sensor: { state, attributes }
//   GET /                    a plain page with the same, for a quick look in a browser

import http from "node:http";
import * as espn from "../server/espn";
import { LEAGUES } from "../server/leagues";
import type { Game, GameSide, Team } from "../shared/types";

const league = LEAGUES.find((l) => l.key === "college-football")!;
const followed = (process.env.SPORTSDESK_TEAMS ?? "IU").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
const port = Number(process.env.SPORTSDESK_PORT ?? 8892);

// How often ESPN is asked: often while a followed game is on or about to start, rarely otherwise.
const LIVE_MS = 10_000;
const SOON_MS = 30 * 60_000; // "about to start": within half an hour
const IDLE_MS = 5 * 60_000;
const TEAMS_MS = 6 * 60 * 60_000;

type Sensor = { state: "PRE" | "IN" | "POST" | "NOT_FOUND"; attributes: Record<string, unknown> };

let teams: Team[] = [];
let teamsAt = 0;
let games: Game[] = [];
let lastUpdate = "";
let lastError = "";

async function poll(): Promise<number> {
  try {
    if (!teams.length || Date.now() - teamsAt > TEAMS_MS) {
      const read = await espn.teams(league);
      teams = read.teams;
      teamsAt = Date.now();
    }
    const sb = await espn.scoreboard(league);
    games = sb.games;
    // Opponents from lower divisions aren't in the league's list; the scoreboard knows them.
    for (const o of sb.opponents) if (!teams.some((t) => t.abbr === o.abbr)) teams.push(o);
    lastUpdate = new Date().toISOString();
    lastError = "";
  } catch (err) {
    lastError = String(err instanceof Error ? err.message : err);
    console.error("[Sports Desk service] ESPN failed:", lastError);
    return LIVE_MS;
  }
  const mine = games.filter((g) => followed.some((abbr) => plays(g, abbr)));
  const live = mine.some((g) => g.state === "in" || (g.state === "pre" && g.start && g.start - Date.now() < SOON_MS));
  return live ? LIVE_MS : IDLE_MS;
}

const plays = (g: Game, abbr: string) => g.home.abbr === abbr || g.away.abbr === abbr;

async function loop() {
  const wait = await poll();
  setTimeout(loop, wait);
}

// "13:29 - 4th" to a quarter and a clock; "Halftime" and the like have neither.
function clockOf(detail: string): { quarter?: number; clock?: string } {
  const m = detail.match(/^(\d{1,2}:\d{2})\s*-\s*(\d)(?:st|nd|rd|th)/i);
  if (m) return { clock: m[1], quarter: Number(m[2]) };
  const ot = detail.match(/^(\d{1,2}:\d{2})\s*-\s*(\d*)OT/i);
  if (ot) return { clock: ot[1], quarter: 4 + Number(ot[2] || 1) };
  return {};
}

// "in 2 days", "in 3 hours", "in 20 minutes", "now".
function untilText(start: number): string {
  const ms = start - Date.now();
  if (ms <= 0) return "now";
  const min = Math.round(ms / 60_000);
  if (min < 60) return `in ${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.round(min / 60);
  if (h < 48) return `in ${h} hour${h === 1 ? "" : "s"}`;
  return `in ${Math.round(h / 24)} days`;
}

function sideAttributes(prefix: "team" | "opponent", side: GameSide, homeAway: "home" | "away", state: Game["state"], other: GameSide) {
  const t = teams.find((x) => x.abbr === side.abbr);
  const out: Record<string, unknown> = {
    [`${prefix}_abbr`]: side.abbr,
    [`${prefix}_id`]: t?.id ?? null,
    [`${prefix}_name`]: t?.short ?? side.abbr,
    [`${prefix}_long_name`]: t?.name ?? side.abbr,
    [`${prefix}_logo`]: t?.logo ?? null,
    [`${prefix}_colors`]: t ? [`#${t.color}`, `#${t.alt}`] : null,
    [`${prefix}_record`]: side.record || null,
    [`${prefix}_rank`]: side.rank ?? null,
    [`${prefix}_homeaway`]: homeAway,
  };
  if (state !== "pre") out[`${prefix}_score`] = Number(side.score) || 0;
  if (state === "post") out[`${prefix}_winner`] = (Number(side.score) || 0) > (Number(other.score) || 0);
  return out;
}

function sensorOf(abbr: string): Sensor {
  const base = {
    sport: "football",
    league: league.short,
    sport_path: "football",
    league_path: league.key,
    team_abbr: abbr,
    last_update: lastUpdate,
    api_message: lastError || null,
  };
  const g = games.find((x) => plays(x, abbr));
  if (!g) {
    const t = teams.find((x) => x.abbr === abbr);
    return { state: "NOT_FOUND", attributes: { ...base, team_name: t?.short ?? abbr, team_long_name: t?.name ?? abbr, team_logo: t?.logo ?? null, api_message: lastError || "No game this week" } };
  }
  const home = g.home.abbr === abbr;
  const us = home ? g.home : g.away;
  const them = home ? g.away : g.home;
  const state = g.state === "pre" ? "PRE" : g.state === "in" ? "IN" : "POST";
  const attributes: Record<string, unknown> = {
    ...base,
    date: g.start ? new Date(g.start).toISOString() : null,
    kickoff_in: g.start ? untilText(g.start) : null,
    event_name: g.note || null,
    tv_network: g.tv || null,
    event_url: `https://www.espn.com/college-football/game/_/gameId/${g.id}`,
    ...sideAttributes("team", us, home ? "home" : "away", g.state, them),
    ...sideAttributes("opponent", them, home ? "away" : "home", g.state, us),
    // Sports Desk's own, beyond Team Tracker's names.
    game_id: g.id,
    status_text: g.detail,
  };
  if (g.state === "pre" && g.odds) {
    attributes.odds = g.odds.line || null;
    attributes.overunder = g.odds.total || null;
  }
  if (g.state === "in") {
    const { quarter, clock } = clockOf(g.detail);
    attributes.quarter = quarter ?? null;
    attributes.clock = clock ?? null;
    const holder = g.possession ? (g.possession === "home" ? g.home : g.away) : undefined;
    attributes.possession = holder ? teams.find((t) => t.abbr === holder.abbr)?.id ?? null : null;
    attributes.down_distance_text = g.down ? `${g.down.text} at ${g.down.spot}` : null;
    attributes.situation = g.situation || null;
    attributes.red_zone = g.down?.redZone ?? false;
  }
  return { state, attributes };
}

function send(res: http.ServerResponse, status: number, body: unknown, type = "application/json") {
  res.writeHead(status, { "Content-Type": `${type}; charset=utf-8`, "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" });
  res.end(typeof body === "string" ? body : JSON.stringify(body, null, 2));
}

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const server = http.createServer((req, res) => {
  const path = (req.url ?? "/").split("?")[0].replace(/\/+$/, "") || "/";
  if (path === "/api/teams") return send(res, 200, Object.fromEntries(followed.map((abbr) => [abbr, sensorOf(abbr)])));
  const one = path.match(/^\/api\/teams\/([A-Za-z&]{1,6})$/);
  if (one) return send(res, 200, sensorOf(one[1].toUpperCase()));
  if (path === "/") {
    const body = followed.map((abbr) => `<h2>${escapeHtml(abbr)}</h2><pre>${escapeHtml(JSON.stringify(sensorOf(abbr), null, 2))}</pre>`).join("");
    return send(res, 200, `<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=10><title>Sports Desk service</title><body style="font-family:sans-serif">${body}</body>`, "text/html");
  }
  send(res, 404, { error: "Not found. Try /api/teams" });
});

await poll();
server.listen(port, () => console.log(`[Sports Desk service] college football, following ${followed.join(", ")}, on http://localhost:${port}`));
setTimeout(loop, LIVE_MS);
