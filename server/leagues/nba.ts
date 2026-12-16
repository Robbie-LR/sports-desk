import { playoffRound, type League } from "../league";
import { byDay } from "../schedule";

const perGame = (value: string) => ({ text: value, long: value });
const oneDecimal = (n: number) => n.toFixed(1);

export const nba: League = {
  key: "nba",
  sport: "basketball",
  name: "NBA",
  schedule: byDay,
  rename: { UTAH: "UTA" }, // the only one with four letters, too wide next to a score
  note: playoffRound,
  seasonStats: "game",
  stats: [
    {
      // The team's points are the score right above, so show how well it shot instead.
      label: "Shooting",
      total: (totals) => (totals.get("fieldGoalPct") ? `${totals.get("fieldGoalPct")}%` : ""),
      leader: "points",
      // "14/27 FG, 9/10 FT" is the summary; free throws don't fit.
      player: (value, summary) => ({
        text: value && `${value} pts`,
        long: value && [`${value} pts`, summary.match(/\d+\/\d+ FG/)?.[0]].filter(Boolean).join(", "),
      }),
      season: { label: "Points per game", total: "avgPoints", leader: "pointsPerGame" },
      seasonPlayer: perGame,
    },
    {
      label: "Rebounds",
      total: (totals) => totals.get("totalRebounds") ?? "",
      leader: "rebounds",
      player: (value) => ({ text: value, long: value }),
      season: { label: "Rebounds per game", total: "avgRebounds", leader: "reboundsPerGame" },
      seasonPlayer: perGame,
    },
    {
      label: "Assists",
      total: (totals) => totals.get("assists") ?? "",
      leader: "assists",
      player: (value) => ({ text: value, long: value }),
      season: { label: "Assists per game", total: "avgAssists", leader: "assistsPerGame" },
      seasonPlayer: perGame,
    },
  ],
  // Left out: ESPN's player efficiency rating (led by players with a few minutes), its own
  // rating, and the most fouls and turnovers.
  leaders: [
    { name: "pointsPerGame", title: "Points per game" },
    { name: "reboundsPerGame", title: "Rebounds per game" },
    { name: "assistsPerGame", title: "Assists per game" },
    { name: "stealsPerGame", title: "Steals per game" },
    { name: "blocksPerGame", title: "Blocks per game" },
    { name: "3PointsMadePerGame", title: "Threes per game" },
    { name: "fieldGoalPercentage", title: "Field goal %" },
    { name: "3PointPct", title: "Three-point %", format: ({ value }) => oneDecimal(value * 100) }, // ESPN's text is only "0.5"
    { name: "FreeThrowPct", title: "Free throw %" },
    { name: "minutesPerGame", title: "Minutes per game" },
    { name: "points", title: "Total points", format: ({ value }) => String(Math.round(value)) }, // not "811.0"
    { name: "doubleDouble", title: "Double-doubles", format: ({ value }) => String(Math.round(value)) },
  ],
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
};
