import { playoffRound, type League } from "../league";
import { byDay } from "../schedule";
import { counts, most, rowsOf } from "../tables";

const batters = (tables: any[]) => rowsOf(tables, ["batting"]);
const pitchers = (tables: any[]) => rowsOf(tables, ["pitching"]);

// Averages are written without the zero in front: ".280", but "1.033".
const average = (n: number) => n.toFixed(3).replace(/^0/, "");
const twoDecimals = (n: number) => n.toFixed(2);
const both = (text: string) => ({ text, long: text });
// A season total per game, from the team's season numbers.
const perGame = (totals: Map<string, string>, name: string) => {
  const [n, games] = [name, `${name.split(".")[0]}.teamGamesPlayed`].map((x) => Number(totals.get(x)));
  return games > 0 && isFinite(n) ? twoDecimals(n / games) : "";
};

// A probable starter's number for the season, e.g. "ERA".
const starterStat = (starter: any, name: string) =>
  String(starter?.statistics?.splits?.categories?.find((c: any) => c.name === name)?.displayValue ?? "");

// Nearly every game is on MLB.TV, so it is only named if there is nothing else. With several
// channels, as many as fit.
const MAX_TV = 13;
function tv(names: string): string {
  const all = names.split("/").map((n) => n.replace("MLB Net", "MLBN"));
  const others = all.filter((n) => n !== "MLB.TV");
  if (!others.length) return names;
  return others.reduce((text, n) => (`${text}/${n}`.length <= MAX_TV ? `${text}/${n}` : text));
}

// ESPN's notes are about rained out games, doubleheaders, games abroad and the playoffs.
function note(headline: string): string {
  const doubleheader = headline.match(/Doubleheader . Game (\d)/)?.[1];
  if (doubleheader) return `Doubleheader game ${doubleheader}`;
  const makeup = headline.match(/Makeup (?:date|on) (.+)/)?.[1];
  if (makeup) return `Makeup ${makeup}`;
  return (
    headline.match(/World Tour: (.+)/)?.[1] ??
    playoffRound(headline.replace(/^([AN]L)WC /, "$1 Wild Card "))
  );
}

// "2 outs, runners on 1st and 3rd". Nothing between innings.
function situation(s: any, detail: string): string {
  if (/^(Mid|End)/.test(detail) || !(s.outs < 3)) return "";
  const on = [s.onFirst && "1st", s.onSecond && "2nd", s.onThird && "3rd"].filter(Boolean);
  const runners = on.length === 3 ? "bases loaded" : on.length ? `runner${on.length > 1 ? "s" : ""} on ${on.join(" and ")}` : "";
  return [`${s.outs} out${s.outs === 1 ? "" : "s"}`, runners].filter(Boolean).join(", ");
}

export const mlb: League = {
  key: "mlb",
  sport: "baseball",
  name: "MLB",
  schedule: byDay,
  tv,
  note,
  situation,
  // 3 division winners and 3 wild cards per league.
  standings: { playoffSpots: 6 },
  seasonStats: "team",
  seasonLeaders: "team",
  stats: [
    {
      label: "Hits",
      better: "higher",
      total: (totals) => totals.get("batting.hits") ?? "",
      top: (tables) => {
        const p = most(batters(tables), (x) => x.num("H") + x.num("HR") / 10 + x.num("RBI") / 1000); // as many hits: home runs first
        if (!p) return undefined;
        const text = p.text("H-AB");
        return { player: p.player, text, long: [text, counts([[p.num("HR"), "HR"], [p.num("RBI"), "RBI"]])].filter(Boolean).join(", ") };
      },
      // What a baseball game is announced with. Once neither is known, such as days ahead, the teams'.
      season: {
        label: "Starting pitcher ERA",
        better: "lower",
        total: (_, starters) => starterStat(starters[0], "ERA"),
        top: ([starter]) => {
          if (!starter?.athlete) return undefined;
          const record = `${starterStat(starter, "wins") || 0}-${starterStat(starter, "losses") || 0}`;
          const strikeouts = starterStat(starter, "strikeouts");
          return {
            player: starter.athlete.shortName ?? starter.athlete.displayName,
            text: record,
            long: [record, strikeouts && `${strikeouts} K`].filter(Boolean).join(", "),
          };
        },
      },
      noStarters: { label: "Team ERA", better: "lower", total: "pitching.ERA", leader: "ERA" },
      seasonPlayer: (value) => both(value && twoDecimals(Number(value))),
    },
    {
      label: "Home runs",
      better: "higher",
      total: (totals) => totals.get("batting.homeRuns") ?? "",
      // Who hit them, or with none the one who brought in the most runs.
      top: (tables) => {
        const p = most(batters(tables), (x) => x.num("HR") * 100 + x.num("RBI"));
        return p && { player: p.player, ...both(counts([[p.num("HR"), "HR"], [p.num("RBI"), "RBI"]])) };
      },
      season: {
        label: "Runs per game",
        total: (totals) => {
          const [runs, games] = ["batting.runs", "batting.teamGamesPlayed"].map((name) => Number(totals.get(name)));
          return games > 0 ? twoDecimals(runs / games) : "";
        },
        leader: "homeRuns",
      },
      seasonPlayer: (value) => both(value && `${value} HR`),
    },
    {
      label: "Strikeouts",
      better: "higher",
      total: (totals) => totals.get("pitching.strikeouts") ?? "",
      // The pitcher who went the longest, usually the starter. "6.2" innings is six and two thirds.
      top: (tables) => {
        const p = most(pitchers(tables), (x) => x.num("IP") + 0.01);
        if (!p) return undefined;
        const [innings, strikeouts] = [`${p.text("IP")} IP`, `${p.num("K")} K`];
        return { player: p.player, text: `${innings}, ${strikeouts}`, long: `${innings}, ${p.num("H")} H, ${p.num("ER")} ER, ${strikeouts}` };
      },
      season: { label: "Batting average", total: "batting.avg", leader: "avg" },
      seasonPlayer: (value) => both(value && average(Number(value))),
    },
    // Only on the full screen.
    {
      label: "Walks",
      extra: true,
      better: "higher",
      total: (totals) => totals.get("batting.walks") ?? "",
      season: { label: "Walks per game", total: (totals) => perGame(totals, "batting.walks") },
    },
    {
      label: "Errors",
      extra: true,
      better: "lower",
      total: (totals) => totals.get("fielding.errors") ?? "",
      season: { label: "Errors per game", total: (totals) => perGame(totals, "fielding.errors") },
    },
  ],
  // ESPN's text has the whole season ("179-567, 42 HR, ..."), so the number itself is used.
  // Left out: its own ratings, and the opponents' average (led by players with one inning).
  leaders: [
    { name: "avg", title: "Batting average", format: ({ value }) => average(value) },
    { name: "homeRuns", title: "Home runs", format: ({ value }) => String(value) },
    { name: "RBIs", title: "Runs batted in", format: ({ value }) => String(value) },
    { name: "runs", title: "Runs", format: ({ value }) => String(value) },
    { name: "hits", title: "Hits", format: ({ value }) => String(value) },
    { name: "stolenBases", title: "Stolen bases", format: ({ value }) => String(value) },
    { name: "OPS", title: "OPS", format: ({ value }) => average(value) },
    { name: "ERA", title: "Earned run average", format: ({ value }) => twoDecimals(value) },
    { name: "wins", title: "Pitcher wins", format: ({ value }) => String(value) },
    { name: "strikeouts", title: "Pitcher strikeouts", format: ({ value }) => String(value) },
    { name: "saves", title: "Saves", format: ({ value }) => String(value) },
    { name: "WHIP", title: "WHIP", format: ({ value }) => twoDecimals(value) },
  ],
  odds: {
    // Not all of these are posted all year: in winter only the World Series and the awards.
    lists: [
      { market: "World Series Winner", key: "title", title: "World Series" },
      { market: "American League Winner", key: "al", title: "AL champion" },
      { market: "National League Winner", key: "nl", title: "NL champion" },
      { market: "MLB - American League - MVP", key: "almvp", title: "AL MVP" },
      { market: "MLB - National League - MVP", key: "nlmvp", title: "NL MVP" },
      { market: "MLB - American League - Cy Young", key: "alcy", title: "AL Cy Young" },
      { market: "MLB - National League - Cy Young", key: "nlcy", title: "NL Cy Young" },
    ],
    divisionName: (name) => name.replace("American League", "AL").replace("National League", "NL"),
    columns: [
      { title: "Division", kind: "division", lists: [] },
      { title: "League", kind: "title", lists: ["al", "nl"] },
      { title: "World Series", kind: "title", lists: ["title"] },
    ],
    // Not the same as in the others: x = won the division (* also has the best record),
    // y = got a wild card, e = out.
    clinched: { division: /[xz*]/, playoffs: /^y$/, out: /^e$/ },
  },
};
