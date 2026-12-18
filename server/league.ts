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
  // the conferences. `logos` has their files on its image server, if those don't have the same
  // numbers, and `darkLogos` the conferences whose logo can't be seen on black.
  group?: { id: string; logos?: Record<string, string>; darkLogos: string[] };
  polls?: { type: string; title: string }[]; // rankings of teams, by ESPN's name for them
  tv?: (name: string) => string; // a shorter version of ESPN's list of channels
  localTv?: boolean; // without a national channel, name the teams' local one

  note?: (headline: string) => string; // a shorter version of ESPN's name for a special game
  situation?: (situation: any, detail: string) => string; // extra line during a game, from ESPN's "situation" and status
  // Before a game, ESPN's game page has the teams' season averages in some leagues ("game").
  // In others they need a request per team ("team").
  seasonStats: "game" | "team";
  seasonLeaders?: "team"; // ask per team for the season's top players too, instead of taking the game page's
  stats: StatDef[]; // the rows under the score, then those only on the full screen (`extra`)
  leaders: LeaderDef[];
  odds: OddsDef;
  // The standings screen, by division: how many teams per conference make the playoffs, and in
  // the NBA the last seed in the play-in. College: `top25` adds the top poll as a page, and
  // `pollOnly` leaves out the conferences (football has too many with too few games).
  standings?: { playoffSpots: number; playIn?: number; top25?: boolean; pollOnly?: boolean; chances?: boolean };
};

// "East 1st Round, Game 1" for ESPN's "East 1st Round - Game 1", in leagues that play a series.
export const playoffRound = (headline: string) => headline.match(/^(.+) - (Game \d)$/)?.slice(1).join(", ") ?? "";

type PlayerText = { text: string; long: string }; // short for home, longer for the full screen
export type TopPlayer = PlayerText & { player: string };
export type StatDef = {
  // During and after a game.
  label: string;
  extra?: boolean; // a team number for the full screen only, without a top player
  better?: Better; // which team gets the longer bar; none without

  // The team's number. `totals` has ESPN's team stats by name, `players` its tables of players.
  total: (totals: Map<string, string>, players: any[]) => string;
  // The top player: from ESPN's list, by its name for the category, or found in its tables.
  leader?: string;
  player?: (value: string, summary: string) => PlayerText;
  top?: (players: any[]) => TopPlayer | undefined;
  // Before it: for the season so far.
  season: SeasonDef;
  noStarters?: SeasonDef; // this instead, until one of the teams has named its starter
  seasonPlayer?: (value: string, numbers: Map<string, string>) => PlayerText; // `numbers`: by ESPN's abbreviation, e.g. "G"
};

// `starters` has hockey's goalies or baseball's starting pitcher, who have their own list at ESPN.
export type SeasonDef = {
  label: string;
  better?: Better; // if it isn't the same as during the game

  total: string | ((totals: Map<string, string>, starters: any[]) => string); // ESPN's name, or how to work it out
  leader?: string;
  top?: (starters: any[]) => TopPlayer | undefined;
};

export type Better = "higher" | "lower";

export type LeaderDef = {
  name: string; // ESPN's name
  title: string;
  format?: (row: { value: number; displayValue: string }) => string; // if ESPN's own text isn't right
  // Only players with at least this much of a stat per team game, by ESPN's group and name.
  // ESPN's own list has none, so a backup with a few good passes leads it.
  minimum?: { stat: string; perGame: number };
};

export type OddsDef = {
  // Where ESPN's API has only some of the bets: the parts of its futures page to read instead.
  pages?: string[];
  // The season-long bets to show, by ESPN's name for them, besides the division winners.
  lists: { market: string; key: string; title: string; manyWin?: boolean }[]; // manyWin: more than one team can win it
  divisionName?: (name: string) => string; // if the bets on divisions don't have the names in the standings
  // The bets shown for each favorite team. Once ESPN marks it as settled, "division" shows
  // Won, "playoffs" shows In, and all but "open" show Out.
  columns: { title: string; kind: "division" | "playoffs" | "title" | "open"; lists: string[] }[];
  // ESPN's marks in the standings. Checked in this order. Leave out if there are no divisions to win.
  clinched?: { division: RegExp; playoffs: RegExp; out: RegExp };
};
