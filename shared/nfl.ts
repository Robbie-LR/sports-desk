// Data shapes shared by the PC side (server/) and the Car Thing screen (src/).
// The server trims ESPN's large feeds down to these small objects before sending,
// so the Car Thing only ever receives a few KB per update.

export type Team = {
  id: string;
  abbr: string;
  name: string; // e.g. "Kansas City Chiefs"
  short: string; // e.g. "Chiefs"
  color: string; // hex without '#'
  logo: string; // remote URL; the client loads it through DeskThing.useProxy()
};

export type GameSide = {
  abbr: string;
  score: string;
  record: string; // e.g. "8-4"
};

export type GameState = "pre" | "in" | "post";

export type Game = {
  id: string;
  state: GameState;
  detail: string; // ESPN's short status text, e.g. "1:24 - 1st", "Final", "12/14 - 1:00 PM EST"
  home: GameSide;
  away: GameSide;
};

export type Leader = {
  category: string; // e.g. "Passing Yards"
  player: string; // e.g. "J. Burrow"
  teamAbbr: string;
  value: string; // display value, e.g. "3759"
  rank: number; // 1 = league leader
};

export type NflState = {
  week: number | null;
  updatedAt: string; // ISO time of the last successful scoreboard fetch
  teams: Team[];
  games: Game[];
  leaders: Leader[]; // top 5 per category
  favorites: string[]; // team abbreviations
  error?: string;
};

// Message names used in DeskThing.send / DeskThing.on on both sides.
export const MSG = {
  STATE: "nflState", // server -> client, payload: NflState
  GET: "get", // client -> server, request: "state"
  SET: "set", // client -> server, request: "favorites", payload: string[]
  REFRESH: "refresh", // client -> server
} as const;
