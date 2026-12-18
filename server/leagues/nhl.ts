import { playoffRound, type League, type TopPlayer } from "../league";
import { byDay } from "../schedule";
import { counts, most, rowsOf } from "../tables";

const skaters = (tables: any[]) => rowsOf(tables, ["forwards", "defenses"]);
const goalies = (tables: any[]) => rowsOf(tables, ["goalies"]);

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
const same = (player: string, text: string): TopPlayer => ({ player, text, long: text });
const seconds = (time: string) => time.split(":").reduce((sum, part) => sum * 60 + Number(part), 0) || 0;

export const nhl: League = {
  key: "nhl",
  sport: "hockey",
  name: "NHL",
  schedule: byDay,
  rename: { UTAH: "UTA" }, // ESPN uses both
  // The long ones are for games on all of ESPN's streams, and TNT's in the playoffs.
  tv: (name) => name.replace("Disney+/ESPN+/Hulu", "ESPN+/Hulu").replace("/HBO Max", "").replace("NHL Net", "NHLN"),
  note: (headline) => headline.match(/Winter Classic|Heritage Classic|Stadium Series|Global Series/)?.[0] ?? playoffRound(headline), // without the sponsor
  situation: (s) => (s.powerPlay === true ? "Power play" : s.emptyNet === true ? "Empty net" : ""),
  seasonStats: "game",
  stats: [
    {
      label: "Shots",
      better: "higher",
      total: (totals) => totals.get("shotsTotal") ?? "",
      top: (tables) => {
        const p = most(skaters(tables), (x) => x.num("S")); // "SOG" is for shootout goals
        return p && same(p.player, count(p.num("S"), "shot"));
      },
      season: { label: "Goals per game", total: "avgGoals", leader: "goals" },
      seasonPlayer: (value) => ({ text: value && `${value} goals`, long: value && `${value} goals` }),
    },
    {
      // Goals per power play, with the team's top scorer.
      label: "Power play",
      better: "higher",
      total: (totals) => (totals.get("powerPlayOpportunities") ? `${totals.get("powerPlayGoals")}/${totals.get("powerPlayOpportunities")}` : ""),
      top: (tables) => {
        const p = most(skaters(tables), (x) => x.num("G") * 1.01 + x.num("A")); // as many points: more goals first
        return p && same(p.player, counts([[p.num("G"), "G"], [p.num("A"), "A"]]));
      },
      season: { label: "Power play %", total: "powerPlayPct", leader: "points" },
      seasonPlayer: (value, numbers) => ({
        text: value && `${value} pts`,
        long: value && [`${value} pts`, numbers.has("G") && `${numbers.get("G")} G`, numbers.has("A") && `${numbers.get("A")} A`].filter(Boolean).join(", "),
      }),
    },
    {
      label: "Saves",
      total: (_, tables) => {
        const all = goalies(tables);
        return all.length ? String(all.reduce((sum, g) => sum + g.num("SV"), 0)) : "";
      },
      top: (tables) => {
        const g = most(goalies(tables), (x) => seconds(x.text("TOI")));
        if (!g) return undefined;
        const pct = g.num("SA") ? g.text("SV%") : "";
        return { player: g.player, text: pct, long: pct && `${g.text("SV")} of ${g.text("SA")}, ${pct}` };
      },
      season: {
        label: "Goals against per game",
        better: "lower",
        total: "avgGoalsAgainst",
        // The starter ESPN expects or has confirmed. If it names none, the goalie who played the most.
        top: (list) => {
          const number = (g: any, name: string) => String(g.statistics?.find((s: any) => s.name === name)?.displayValue ?? "");
          const g = list.find((x) => x.starting) ?? most(list, (x) => Number(number(x, "games")) || 0);
          if (!g) return undefined;
          // "confirmed, 2.40 GAA" leaves room for the name on the full screen; home has the save percentage.
          const gaa = `${number(g, "avgGoalsAgainst")} GAA`;
          const long = g.starting ? `${g.starting.toLowerCase()}, ${gaa}` : `${gaa}, ${number(g, "savePct")}`;
          return { player: g.shortName ?? g.displayName ?? g.athlete?.shortName, text: number(g, "savePct"), long };
        },
      },
    },
    // Only on the full screen. Before a game ESPN has neither for the season, so two others.
    {
      label: "Hits",
      extra: true,
      total: (totals) => totals.get("hits") ?? "",
      season: { label: "Penalty kill %", better: "higher", total: "penaltyKillPct" },
    },
    {
      label: "Faceoffs won",
      extra: true,
      better: "higher",
      total: (totals) => totals.get("faceoffsWon") ?? "",
      season: { label: "Shots against per game", better: "lower", total: "avgShotsAgainst" },
    },
  ],
  leaders: [
    { name: "points", title: "Points" },
    { name: "goals", title: "Goals" },
    { name: "assists", title: "Assists" },
    { name: "plusMinus", title: "Plus/minus", format: ({ value }) => (value > 0 ? `+${value}` : String(value)) },
    { name: "wins", title: "Goalie wins" },
    { name: "savePct", title: "Save percentage" },
    { name: "avgGoalsAgainst", title: "Goals against average" },
    { name: "shutouts", title: "Shutouts" },
    { name: "penaltyMinutes", title: "Penalty minutes" },
  ],
  odds: {
    // There are no division odds this season. Should they come, they are shown too.
    pages: ["stanleycup", "conference", "division", "award"],
    lists: [
      { market: "Stanley Cup Winner", key: "title", title: "Stanley Cup" },
      { market: "Eastern Conference Winner", key: "east", title: "East champion" },
      { market: "Western Conference Winner", key: "west", title: "West champion" },
      { market: "Hart Trophy Winner", key: "mvp", title: "MVP" },
      { market: "Art Ross Trophy Winner", key: "points", title: "Most points" },
      { market: "Rocket Richard Trophy Winner", key: "goals", title: "Most goals" },
      { market: "Vezina Trophy Winner", key: "goalie", title: "Best goalie" },
      { market: "Norris Trophy Winner", key: "defense", title: "Best defenseman" },
      { market: "Calder Trophy Winner", key: "rookie", title: "Best rookie" },
    ],
    columns: [
      { title: "Division", kind: "division", lists: [] },
      { title: "Conference", kind: "title", lists: ["east", "west"] },
      { title: "Stanley Cup", kind: "title", lists: ["title"] },
    ],
    // y, z or * = won the division (z: best in the conference, *: best in the league),
    // x = in the playoffs, e = out of them.
    clinched: { division: /[yz*]/, playoffs: /^x$/, out: /^e$/ },
  },
  standings: { playoffSpots: 8 }, // 3 from each division and 2 wild cards

};
