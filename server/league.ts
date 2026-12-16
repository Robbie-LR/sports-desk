// What makes a league different from the others. To add one, describe it in a file in
// leagues/ and list it in leagues/index.ts. Everything else is shared.
import type { Schedule } from "./schedule";

export type League = {
  key: string; // ESPN's name for it, also used for the saved picks, e.g. "nfl"
  sport: string; // ESPN's name for the sport, e.g. "football"
  name: string; // e.g. "NFL"
  short?: string; // the name where there is little room
  logo?: string; // path on ESPN's image server, if it isn't in the usual place
  schedule: Schedule; // by week or by day
  rename?: Record<string, string>; // team abbreviations to show instead of ESPN's
  // For college: only the teams in this group of ESPN's, picked by conference. ESPN numbers
  // the conferences; `darkLogos` has the ones whose logo can't be seen on black.
  group?: { id: string; darkLogos: string[] };
  polls?: { type: string; title: string }[]; // rankings of teams, by ESPN's name for them
  note?: (headline: string) => string; // a shorter version of ESPN's name for a special game
  situation?: (situation: any) => string; // extra line during a game, from ESPN's "situation"
  // Before a game, ESPN's game page has the teams' season averages in some leagues ("game").
  // In others they need a request per team ("team").
  seasonStats: "game" | "team";
  stats: StatDef[]; // the rows under the score
  leaders: LeaderDef[];
  odds: OddsDef;
};

type PlayerText = { text: string; long: string }; // short for home, longer for the full screen
export type StatDef = {
  // During and after a game.
  label: string;
  // The team's number. `totals` has ESPN's team stats by name, `players` its tables of players.
  total: (totals: Map<string, string>, players: any[]) => string;
  leader: string; // ESPN's name for the top player in it
  player: (value: string, summary: string) => PlayerText;
  // Before it: for the season so far.
  season: { label: string; total: string; leader: string };
  seasonPlayer: (value: string) => PlayerText;
};

export type LeaderDef = {
  name: string; // ESPN's name
  title: string;
  format?: (row: { value: number; displayValue: string }) => string; // if ESPN's own text isn't right
};

export type OddsDef = {
  // The season-long bets to show, by ESPN's name for them, besides the division winners.
  lists: { market: string; key: string; title: string; manyWin?: boolean }[]; // manyWin: more than one team can win it
  // The bets shown for each favorite team. Once ESPN marks it as settled, "division" shows
  // Won, "playoffs" shows In, and all but "open" show Out.
  columns: { title: string; kind: "division" | "playoffs" | "title" | "open"; lists: string[] }[];
  // ESPN's marks in the standings. Checked in this order. Leave out if there are no divisions to win.
  clinched?: { division: RegExp; playoffs: RegExp; out: RegExp };
};
