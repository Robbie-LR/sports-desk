// Data shapes shared by the PC side (server/) and the Car Thing screen (src/).
// The server trims ESPN's large feeds down to these small objects before sending,
// so the Car Thing only ever receives a few KB per update.

export type Team = {
  id: string;
  abbr: string;
  name: string; // e.g. "Kansas City Chiefs"
  short: string; // e.g. "Chiefs"
  color: string; // hex without '#'
  alt: string; // second team color, hex without '#'
  logo: string; // remote URL of the version made for dark backgrounds; the client loads it through DeskThing.useProxy()
};

export type GameSide = {
  abbr: string;
  score: string;
  record: string; // e.g. "8-4"
};

export type GameState = "pre" | "in" | "post";

// One team's yards in a category, and its top player. For a game that hasn't started
// these are season totals.
export type SideStat = {
  total: string; // team yards, e.g. "210"
  player: string; // e.g. "J. Goff"
  text: string; // the player's numbers, e.g. "24/38, 287 YDS, 3 TD"
};

export type StatLine = {
  label: string; // "Passing", "Rushing" or "Receiving"
  away: SideStat;
  home: SideStat;
};

// The betting line before kickoff. It stays the same once the game starts.
export type Odds = {
  line: string; // favorite and spread, e.g. "BUF -2.5"
  total: string; // over/under, e.g. "55.5"
  awayMl: string; // moneylines, e.g. "+124"
  homeMl: string;
};

export type Game = {
  id: string;
  state: GameState;
  detail: string; // ESPN's short status text, e.g. "1:24 - 1st", "Final"
  day: string; // kickoff in the PC's time zone, e.g. "Sat 12/19"
  time: string; // e.g. "7:20 PM", or "TBD"
  home: GameSide;
  away: GameSide;
  situation: string; // live games only, e.g. "3rd & 7 at PIT 30"
  tv: string; // e.g. "ESPN"
  stats: StatLine[]; // only for the favorites' games
  odds?: Odds;
};

export type Leader = {
  category: string; // e.g. "Passing Yards"
  player: string; // e.g. "J. Burrow"
  teamAbbr: string;
  value: string; // display value, e.g. "3759"
  rank: number; // 1 = league leader
};

export type Week = {
  key: string; // ESPN's season type and number: "2-14" is regular season week 14, "3-1" is Wild Card
  label: string; // e.g. "Week 14" or "Wild Card"
  dates: string; // e.g. "Dec 9-15"
};

// Season-long betting odds, e.g. who wins the Super Bowl.
export type OddsEntry = {
  abbr: string; // the team, or the player's team
  player?: string; // e.g. "B. Purdy"; missing when the bet is on a team
  odds: string; // e.g. "+280"
};

export type OddsList = {
  key: string; // "superbowl", "afc", "nfc", "playoffs", "record", "mvp", ...
  title: string; // e.g. "Super Bowl"
  entries: OddsEntry[]; // most likely first
  partial: boolean; // true if the favorite is missing, which happens once a bet is nearly settled
};

export type DivisionOdds = {
  name: string; // e.g. "NFC North"
  entries: OddsEntry[];
  note: string; // e.g. "SF clinched", empty if the odds say it all
};

export type SeasonOdds = {
  source: string; // the sportsbook, e.g. "DraftKings"
  updatedText: string; // local clock text, e.g. "9:13 PM"
  divisions: DivisionOdds[];
  lists: OddsList[];
  settled: Record<string, "division" | "playoffs" | "out">; // what teams have already won or lost
};

export type NflState = {
  session: number; // when this copy of the PC side started; the newest one wins
  weeks: Week[]; // the weeks that can be picked
  week: Week | null; // the week whose games are below
  currentWeek: string; // key of the week being played now
  updatedAt: string; // ISO time of the last successful scoreboard fetch
  updatedText: string; // the same time as local clock text, e.g. "9:13 PM". Made on the
  // PC because the Car Thing's clock is set to UTC and its browser can't format times.
  teams: Team[];
  games: Game[];
  byes: string[]; // abbreviations of the teams on bye this week
  leaders: Leader[]; // top 10 per category, in rank order
  seasonOdds?: SeasonOdds; // missing until it has loaded
  favorites: string[]; // team abbreviations
  favoritesReady: boolean; // false until the saved picks have loaded, so "not loaded
  // yet" is never mistaken for "no teams picked"
  error?: string;
};

// Message names used in DeskThing.send / DeskThing.on on both sides.
export const MSG = {
  STATE: "nflState", // server -> client, payload: NflState
  GET: "get", // client -> server, request: "state"
  SET: "set", // client -> server, request: "favorites" (payload: string[]), "week" (payload: a
  // Week key), or "active" (someone is using the screen, so stay on the picked week)
  REFRESH: "refresh", // client -> server
} as const;
