import type { League, StatDef } from "../league";
import { byWeek } from "../schedule";

// A player's numbers, shortened. "13/25, 222 YDS, 2 TD, 1 INT" becomes "222 · 2 TD" on home
// ("2,528" for season totals, which are longer) and "222 yds, 2 TD, 1 INT" on the full screen.
const playerText = (value: string, season: boolean) => {
  const parts = value.split(", ");
  const yards = parts.find((p) => p.endsWith(" YDS"))?.replace(" YDS", "") ?? value;
  return {
    text: [yards, season ? "" : parts.find((p) => p.endsWith(" TD"))].filter(Boolean).join(" · "),
    long: parts
      .filter((p) => !/^\d+\/\d+$/.test(p))
      .join(", ")
      .replace(/\b(YDS|CAR|REC)\b/g, (m) => m.toLowerCase()),
  };
};

const yards = (kind: string, teamStat: string, leader: string, total?: StatDef["total"]): StatDef => ({
  label: `${kind} yards`,
  better: "higher",
  total: total ?? ((totals) => totals.get(teamStat) ?? ""),
  leader,
  player: (value) => playerText(value, false),
  season: { label: `Season ${kind.toLowerCase()} yards`, total: teamStat, leader },
  seasonPlayer: (value) => playerText(value, true),
});

// Under the score in a game: the same in college.
export const footballStats: StatDef[] = [
  // Team passing is net of sacks, which is how the NFL counts it, so it can be lower than
  // the quarterback's own total.
  yards("Passing", "netPassingYards", "passingYards"),
  yards("Rushing", "rushingYards", "rushingYards"),
  // During a game, team receiving is only in the players' table.
  yards("Receiving", "receivingYards", "receivingYards", (_, players) => {
    const table = players.find((s) => s.name === "receiving");
    return table?.totals?.[table.labels?.indexOf("YDS")] ?? "";
  }),
  // Only on the full screen.
  {
    label: "Third downs",
    extra: true,
    better: "higher",
    total: (totals) => (totals.get("thirdDownEff") ?? "").replace("-", "/"), // "4-13"
    season: { label: "Third down %", total: (totals) => (totals.get("thirdDownConvPct") ? `${Number(totals.get("thirdDownConvPct")).toFixed(1)}%` : "") },
  },
  {
    label: "Turnovers",
    extra: true,
    better: "lower",
    total: (totals) => totals.get("turnovers") ?? "",
    season: {
      label: "Turnover margin",
      better: "higher",
      total: (totals) => {
        const n = Number(totals.get("turnOverDifferential"));
        return totals.has("turnOverDifferential") && isFinite(n) ? (n > 0 ? `+${n}` : String(n)) : "";
      },
    },
  },
];

export const nfl: League = {
  key: "nfl",
  sport: "football",
  name: "NFL",
  schedule: byWeek,
  situation: (s) => s.downDistanceText ?? "",
  seasonStats: "team",
  stats: footballStats,
  leaders: [
    { name: "passingYards", title: "Passing yards" },
    { name: "rushingYards", title: "Rushing yards" },
    { name: "receivingYards", title: "Receiving yards" },
    { name: "totalTackles", title: "Total tackles" },
    { name: "sacks", title: "Sacks" },
    { name: "kickoffYards", title: "Kickoff yards" },
    { name: "interceptions", title: "Interceptions" },
    { name: "passingTouchdowns", title: "Passing TDs" },
    // The NFL's minimum: 14 passes per team game.
    { name: "quarterbackRating", title: "QB rating", format: ({ value }) => value.toFixed(1), minimum: { stat: "passing.passingAttempts", perGame: 14 } },
    { name: "rushingTouchdowns", title: "Rushing TDs" },
    { name: "receptions", title: "Receptions" },
    { name: "receivingTouchdowns", title: "Receiving TDs" },
    { name: "totalPoints", title: "Total points" },
    { name: "totalTouchdowns", title: "Total TDs" },
    { name: "puntYards", title: "Punt yards" },
    { name: "passesDefended", title: "Passes defended" },
  ],
  odds: {
    // Left out: Coach of the Year and Offensive Rookie, whose favorites ESPN doesn't list.
    lists: [
      { market: "Super Bowl Winner", key: "superbowl", title: "Super Bowl" },
      { market: "AFC Champion", key: "afc", title: "AFC champion" },
      { market: "NFC Champion", key: "nfc", title: "NFC champion" },
      { market: "NFL - To Make the Playoffs", key: "playoffs", title: "Make the playoffs", manyWin: true },
      { market: "NFL - Team To Win Most Games (reg. season)", key: "record", title: "Best record" },
      { market: "Regular Season MVP", key: "mvp", title: "MVP" },
      { market: "Offensive Player of the Year", key: "opoy", title: "Offensive player" },
      { market: "Defensive Player of the Year", key: "dpoy", title: "Defensive player" },
      { market: "Defensive Rookie of the Year", key: "droy", title: "Defensive rookie" },
      { market: "Comeback Player of the Year", key: "comeback", title: "Comeback player" },
      { market: "Most Regular Season Passing Yards", key: "passing", title: "Most passing yards" },
      { market: "Most Regular Season Receiving Yards", key: "receiving", title: "Most receiving yards" },
    ],
    columns: [
      { title: "Division", kind: "division", lists: [] },
      { title: "Conference", kind: "title", lists: ["afc", "nfc"] },
      { title: "Super Bowl", kind: "title", lists: ["superbowl"] },
      { title: "Playoffs", kind: "playoffs", lists: ["playoffs"] },
      { title: "Best record", kind: "open", lists: ["record"] },
    ],
    // z or * = won the division, x or y = in the playoffs, e = out of them.
    clinched: { division: /[z*]/, playoffs: /[xy]/, out: /^e$/ },
  },
  standings: { playoffSpots: 7 },
};
