// Data shapes shared by the PC side (server/) and the Car Thing screen (src/).
// The server trims ESPN's large feeds down to these small objects before sending,
// so the Car Thing only ever receives a few KB per update.
//
// Nothing here belongs to one league. Wording and layout that differ between leagues are
// sent along in LeagueInfo, so the screen code never has to ask which league it is showing.

export type LeagueInfo = {
  key: string; // e.g. "nfl"
  name: string; // e.g. "College football"
  short: string; // the same where there is little room, e.g. "NCAAF"
  logo: string;
  pickTitle: string; // title of the week or day picker, e.g. "Pick a week"
  nowText: string; // marks the current one there, e.g. "This week". Empty for days: it can be an earlier or later one
  emptyText: string; // e.g. "No games this week"
  pickerColumns: number;
  national: boolean; // the leaders are the country's rather than a league's
};

export type Team = {
  id: string;
  abbr: string;
  name: string; // e.g. "Kansas City Chiefs"
  short: string; // e.g. "Chiefs"
  color: string; // hex without '#'
  alt: string; // second team color, hex without '#'
  logo: string; // remote URL of the version made for dark backgrounds; the client loads it through DeskThing.useProxy()
  extra?: boolean; // only an opponent, such as a college from a lower division, so it can't be picked
};

// The team picker's pages, in leagues with too many teams for one screen: the conferences.
export type TeamGroup = {
  name: string;
  logo: string; // empty if there is none
  onWhite: boolean; // the logo is too dark for the black background
  teams: string[]; // team abbreviations
};

export type GameSide = {
  abbr: string;
  rank?: number; // only in college: the place in the top 25, or in basketball's national tournament the seed
  score: string;
  record: string; // e.g. "8-4"
  starter?: { id: string; confirmed: boolean }; // hockey: the goalie ESPN expects to start
};

export type GameState = "pre" | "in" | "post";

// One team's number in a category, and its top player. For a game that hasn't started
// these are for the season so far.
export type SideStat = {
  total: string; // the team's, e.g. "210"
  player: string; // e.g. "J. Goff"
  text: string; // the player's numbers, short enough for home, e.g. "287 · 3 TD"
  long: string; // the same for the full screen, e.g. "287 yds, 3 TD"
};

export type StatLine = {
  label: string; // e.g. "Passing yards" or "Season passing yards"
  away: SideStat;
  home: SideStat;
  better?: "higher" | "lower"; // which number gets the longer bar; no bar without
  extra?: boolean; // only on the full screen: a team number, without a top player
};

// The betting line before the game. It stays the same once the game starts.
export type Odds = {
  line: string; // favorite and spread, e.g. "BUF -2.5", or in hockey its moneyline, e.g. "PHI -148"
  total: string; // over/under, e.g. "55.5"
  awayMl: string; // moneylines, e.g. "+124"
  homeMl: string;
};

// Hockey: the team on a power play (null when both are short, as in 4 on 4), the skaters
// ("5 on 4", that team's first) and the time until the short team gets a player back.
export type PowerPlay = { team: "away" | "home" | null; skaters: string; left: string };

// Basketball: a team's fouls in this quarter (college: half), whether it is in the bonus (the
// other team's fouls give it free throws; college has a double bonus) and its timeouts left.
export type HoopsSide = { fouls: number; bonus: "" | "bonus" | "double"; timeouts: number };
export type HoopsLine = { away: HoopsSide; home: HoopsSide };

// Baseball: runners on 1st, 2nd and 3rd, the count, the outs, and who is batting and pitching.
export type Diamond = { bases: [boolean, boolean, boolean]; balls: number; strikes: number; outs: number; batter: string; pitcher: string };

export type Game = {
  id: string;
  state: GameState;
  detail: string; // ESPN's short status text, e.g. "1:24 - 1st", "Final"
  brief: string; // the same for a narrow column, e.g. "1st", "F", "Sat"
  start: number; // in milliseconds, 0 if unknown
  day: string; // the same in the PC's time zone, e.g. "Sat 12/19"
  time: string; // e.g. "7:20 PM", or "TBD"
  when: string; // both, for a row: "Sat 7:20 PM", or "12/26 7:20 PM" if it is more than a week away
  note: string; // what is special about the game, e.g. "Gasparilla Bowl"
  home: GameSide;
  away: GameSide;
  situation: string; // live games only, e.g. "3rd & 7 at PIT 30"
  possession?: "home" | "away"; // football, during play: the team with the ball
  down?: { text: string; spot: string; redZone: boolean }; // football, during play: "3rd & 7", "PIT 30", inside the 20
  // NFL, live: ESPN's chance of each team winning, in percent to one decimal. `swing` names the
  // team that just gained at least 10 points of it, and `by` how many; both stay for two minutes.
  win?: { away: number; home: number; swing?: "away" | "home"; by?: number };
  powerPlay?: PowerPlay; // hockey, live, for the favorites' games
  hoops?: HoopsLine; // basketball, live, for the favorites' games
  diamond?: Diamond; // baseball, during an at-bat
  tv: string; // e.g. "ESPN"
  stats: StatLine[]; // only for the favorites' games
  odds?: Odds;
};

export type LeaderRow = { player: string; abbr: string; value: string };
export type LeaderList = {
  title: string; // e.g. "Passing yards"
  poll?: boolean; // a ranking of teams: 25 of them, with their records as the value
  rows: LeaderRow[]; // in rank order, the league leader first
};

// What the games are grouped by: a week in the NFL, a day in the NBA.
export type Period = {
  key: string;
  label: string; // e.g. "Week 14" or "Wed 12/16"
  big: string; // the same for a cell of the picker, e.g. "14" or "16"
  small: string; // the line under it, e.g. "Dec 9-15" or "Wed, Dec"
};

// Season-long betting odds, e.g. who wins the Super Bowl.
export type OddsEntry = {
  abbr: string; // the team, or the player's team
  player?: string; // e.g. "B. Purdy"; missing when the bet is on a team
  odds: string; // e.g. "+280"
};

export type OddsList = {
  key: string; // "superbowl", "mvp", ...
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
  divisions: DivisionOdds[]; // one conference after the other
  lists: OddsList[];
  columns: string[]; // the bets shown side by side for each favorite team, e.g. "Division"
  byTeam: Record<string, string[]>; // each team's odds in those columns, or "Won", "In", "Out", "-"
};

// One team's line in the standings.
export type StandingRow = {
  abbr: string;
  seed: number; // its place in the conference: the top ones make the playoffs. 0 if unknown
  record: string; // e.g. "10-3", or with ties "10-3-1"
  pct: string; // win percentage, e.g. ".769"
  gb: string; // games behind the division leader, "-" for the leader
  div: string; // record against its division, e.g. "3-1"
  conf: string; // against its conference
  diff: string; // points scored minus allowed, e.g. "+79"
  streak: string; // e.g. "W2"
  clinched: "bye" | "division" | "playoffs" | "out" | ""; // what it has already won or lost
  last10?: string; // NBA and NHL: the last ten games, e.g. "6-4" or "6-2-2"
  home?: string; // MLB and college basketball: the record at home and away
  road?: string;
  gp?: string; // NHL: games played
  points?: string; // NHL: standings points
};

// A division, best team first.
export type StandingGroup = { name: string; conference: string; rows: StandingRow[] }; // college: conference ""

// NFL: ESPN's chances (FPI), in percent: to make the playoffs, win the division, reach the
// divisional round, the conference title game and the Super Bowl, and win it.
export type Chances = { playoffs: number; division: number; divRound: number; confGame: number; superBowl: number; title: number };
// NFL: a favorite's games left in the regular season.
export type Race = { abbr: string; left: { opp: string; home: boolean; day: string }[] };

// College: a team in the top poll. `previous` is its rank last week, 0 if it wasn't ranked.
export type RankRow = { rank: number; abbr: string; record: string; previous: number };

export type Standings = {
  league: string; // whose: the columns and the playoff format differ
  divisions: StandingGroup[]; // a conference's one after the other
  playoffSpots: number; // per conference; in the NHL, 3 per division and 2 wild cards
  playIn?: number; // NBA: the last seed in the play-in
  top25?: { title: string; rows: RankRow[] }; // college: the top poll
  chances?: Record<string, Chances>; // NFL, by team
  races?: Race[]; // NFL: the favorites', in the order they were picked
  updatedText: string;
};

// Everything about one league.
export type LeagueState = {
  periods: Period[]; // the weeks or days that can be picked
  period: Period | null; // the one whose games are below
  currentPeriod: string; // key of the one being played now
  updatedText: string; // time of the last successful update, e.g. "9:13 PM". Made on the PC
  // because the Car Thing's clock is set to UTC and its browser can't format times.
  teams: Team[];
  groups: TeamGroup[]; // empty if all teams fit on one screen
  games: Game[]; // in the order to list them
  repeats: Record<string, string>; // for teams that play more than once in the period: the id of the game to show
  nextGames: Game[]; // for favorites not playing in the current period (only in leagues that play by day)
  byes: string[]; // abbreviations of the teams on bye
  leaders: LeaderList[];
  seasonOdds?: SeasonOdds; // missing until it has loaded
  standings?: Standings; // only in leagues that show them (the NFL), once loaded
  error?: string;
};

// How far the dial moves in lists. See useHardware.ts.
export type ScrollSpeed = "slow" | "normal" | "fast" | "faster";

// How the two teams' colors meet at the top of the game card: on a slanted line, or blended.
export type CardColors = "line" | "blend";

export type DeskState = LeagueState & {
  session: number; // when this copy of the PC side started; the newest one wins
  league: LeagueInfo; // the league all of this is about
  leagues: LeagueInfo[]; // all that can be opened, with All my teams as the first
  scroll: ScrollSpeed;
  cardColors: CardColors;
  favorites: string[]; // team abbreviations
  favoritesReady: boolean; // false until the saved picks have loaded, so "not loaded
  // yet" is never mistaken for "no teams picked"
};

// A favorite team's game, or the favorites of one league that aren't playing.
export type MyGame = { league: string; game?: Game; next?: boolean; off?: Team[]; bye?: boolean };

// "All my teams": the favorites of every league. Sent instead of a DeskState while it is open.
export type AllState = {
  session: number;
  league: LeagueInfo; // its entry in the list of leagues
  leagues: LeagueInfo[];
  scroll: ScrollSpeed;
  cardColors: CardColors;
  favoritesReady: boolean;
  picked: Record<string, number>; // how many teams are picked, by league
  mine: MyGame[]; // live games first, then the ones closest to now
  teams: Record<string, Team[]>; // the teams in those games, by league: DET is a team in several
  places: Record<string, Record<string, string>>; // by league and team, its place in its division, e.g. "2nd"
  standingsIn: string[]; // the leagues whose standings can be opened
  updatedText: string;
  loading: boolean; // some league has nothing to show yet
  error?: string;
};

// A moment in a live game, shown over whatever is on the screen (football, the NHL and the NBA).
// In hockey "score" is a goal, "quarter" a period's end, and "powerplay" a penalty that gives one.
// In basketball "run" is a 10-0 run, "lead" a go-ahead or tying basket in the last two minutes,
// and "close" a game within 5 with two minutes left.
export type AlertKind = "score" | "turnover" | "fumble" | "quarter" | "powerplay" | "run" | "lead" | "close" | "homer" | "nohit";
// banner: across the top; full: the whole screen; corner: a card bottom left; strip: along the
// bottom; mixed: the whole screen for touchdowns and turnovers, a banner for the rest.
export type AlertStyle = "banner" | "full" | "corner" | "strip" | "mixed";

export type AlertSide = { abbr: string; score: string; team?: Team };

export type Alert = {
  session: number; // as in DeskState: only the newest copy of the PC side is listened to
  id: string; // ESPN's play id
  kinds: AlertKind[]; // usually one; a pick six is a turnover and a score
  big: boolean; // a touchdown or a turnover: full screen in the "mixed" style
  title: string; // e.g. "Touchdown", "Interception", "End of the 1st"
  detail: string; // e.g. "B.Purdy to C.McCaffrey, 50 yds"; can be empty
  team?: Team; // whose colors: the team that scored or took the ball. None at a quarter's end
  away: AlertSide;
  home: AlertSide;
  clock: string; // e.g. "10:36 · 1st"
  style: AlertStyle;
  seconds: number; // how long it stays up, unless a button or a tap clears it
};

// Message names used in DeskThing.send / DeskThing.on on both sides.
export const MSG = {
  ALERT: "alert", // server -> client, payload: Alert
  STATE: "deskState", // server -> client, payload: DeskState, or AllState for All my teams
  GET: "get", // client -> server, request: "open" (the app was just opened, so start with the
  // league from the settings) or "state" (send everything again)
  SET: "set", // client -> server, request: "league" (payload: its key), "favorites" (payload:
  // { league, teams }), "period" (payload: a Period key), or "active" (someone is using the
  // screen, so stay on the picked period)
} as const;
