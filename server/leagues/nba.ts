import { playoffRound, type League, type LeaderDef, type StatDef } from "../league";
import { byDay } from "../schedule";

const justValue = (value: string) => ({ text: value, long: value });
const whole = ({ value }: { value: number }) => String(Math.round(value));
// ESPN's text can be "0.5" for 50.3%, and its number 0.503 in one league and 50.3 in another.
const percent = ({ value }: { value: number }) => (value > 1 ? value : value * 100).toFixed(1);

// Shared with college basketball.
export const basketballStats: StatDef[] = [
  {
    // The team's points are the score right above, so show how well it shot instead.
    label: "Shooting",
    better: "higher",
    total: (totals) => (totals.get("fieldGoalPct") ? `${totals.get("fieldGoalPct")}%` : ""),
    leader: "points",
    // "14/27 FG, 9/10 FT" is the summary; free throws don't fit.
    player: (value, summary) => ({
      text: value && `${value} pts`,
      long: value && [`${value} pts`, summary.match(/\d+\/\d+ FG/)?.[0]].filter(Boolean).join(", "),
    }),
    season: { label: "Points per game", total: "avgPoints", leader: "pointsPerGame" },
    seasonPlayer: justValue,
  },
  {
    label: "Rebounds",
    better: "higher",
    total: (totals) => totals.get("totalRebounds") ?? "",
    leader: "rebounds",
    player: justValue,
    season: { label: "Rebounds per game", total: "avgRebounds", leader: "reboundsPerGame" },
    seasonPlayer: justValue,
  },
  {
    label: "Assists",
    better: "higher",
    total: (totals) => totals.get("assists") ?? "",
    leader: "assists",
    player: justValue,
    season: { label: "Assists per game", total: "avgAssists", leader: "assistsPerGame" },
    seasonPlayer: justValue,
  },
  // Only on the full screen.
  {
    label: "Three-pointers",
    extra: true,
    better: "higher",
    total: (totals) => (totals.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted") ?? "").replace("-", "/"), // "12-33"
    season: { label: "Three-point %", total: (totals) => (totals.get("threePointFieldGoalPct") ? `${totals.get("threePointFieldGoalPct")}%` : "") },
  },
  {
    label: "Turnovers",
    extra: true,
    better: "lower",
    total: (totals) => totals.get("totalTurnovers") ?? totals.get("turnovers") ?? "",
    season: { label: "Turnovers per game", total: "avgTotalTurnovers" },
  },
];

// Left out: ESPN's player efficiency rating (led by players with a few minutes), its own
// rating, and the most fouls and turnovers.
export const basketballLeaders: LeaderDef[] = [
  { name: "pointsPerGame", title: "Points per game" },
  { name: "reboundsPerGame", title: "Rebounds per game" },
  { name: "assistsPerGame", title: "Assists per game" },
  { name: "stealsPerGame", title: "Steals per game" },
  { name: "blocksPerGame", title: "Blocks per game" },
  { name: "3PointsMadePerGame", title: "Threes per game" },
  { name: "fieldGoalPercentage", title: "Field goal %", format: percent },
  { name: "3PointPct", title: "Three-point %", format: percent },
  { name: "FreeThrowPct", title: "Free throw %", format: percent },
  { name: "minutesPerGame", title: "Minutes per game" },
  { name: "points", title: "Total points", format: whole }, // not "811.0"
  { name: "doubleDouble", title: "Double-doubles", format: whole },
];

export const nba: League = {
  key: "nba",
  sport: "basketball",
  name: "NBA",
  schedule: byDay,
  rename: { UTAH: "UTA" }, // the only one with four letters, too wide next to a score
  note: playoffRound,
  localTv: true, // most games are only on the teams' own channels
  seasonStats: "game",
  stats: basketballStats,
  leaders: basketballLeaders,
  odds: {
    // Left out: Coach of the Year, whose favorite ESPN doesn't list.
    lists: [
      { market: "NBA Championship Winner", key: "title", title: "NBA champion" },
      { market: "Eastern Conference Winner", key: "east", title: "East champion" },
      { market: "Western Conference Winner", key: "west", title: "West champion" },
      { market: "NBA - Regular Season MVP", key: "mvp", title: "MVP" },
      { market: "NBA - Defensive Player of the Year", key: "dpoy", title: "Defensive player" },
      { market: "NBA - Rookie of the Year", key: "roy", title: "Rookie of the year" },
      { market: "NBA - Most Improved Player", key: "mip", title: "Most improved" },
      { market: "NBA - 6th Man of the Year", key: "sixth", title: "Sixth man" },
    ],
    columns: [
      { title: "Division", kind: "division", lists: [] },
      { title: "Conference", kind: "title", lists: ["east", "west"] },
      { title: "NBA champion", kind: "title", lists: ["title"] },
    ],
    // y, z or * = won the division (z: best in the conference, *: best in the league),
    // x or xp = in the playoffs, e = out of them. pb is only a play-in game, so not settled.
    clinched: { division: /[yz*]/, playoffs: /^xp?$/, out: /^e$/ },
  },
  standings: { playoffSpots: 6, playIn: 10 },
};
