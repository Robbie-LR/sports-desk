// The standings screen: one division with its numbers, or a whole conference by playoff place.
// The dial goes through the divisions or the conferences, a press switches between the two.
// The columns and the playoff format are the league's:
//   NFL: 7 per conference by seed.
//   NBA: 6 by seed, then 7-10 in the play-in.
//   NHL: the top 3 of each division and 2 wild cards; the left column is the 8 who are in.
//   MLB: 6 per league by seed: 3 division winners and 3 wild cards.
// College basketball has a page per conference (in two columns when it is big) and the AP
// Top 25; college football only its top poll.
import React from "react";
import type { Race, RankRow, StandingGroup, StandingRow, Standings, Team } from "../shared/types";
import { TeamLogo } from "./ui";
import { teamShades } from "./teamColor";

export type StandingsView = "division" | "conference" | "top25" | "race";

// A chance in percent as shown: "100%", ">99%", "87%", "<1%", "0%".
export const chanceText = (n: number | undefined) =>
  n === undefined || !isFinite(n) ? "-" : n >= 100 ? "100%" : n > 99 ? ">99%" : n >= 1 ? `${Math.round(n)}%` : n > 0 ? "<1%" : "0%";

// Everything here is sized in pixels: Chromium 69 on the Car Thing doesn't share out a height
// through nested flex boxes, so rows sized with flex-1 ran off the bottom of the screen.
export const STANDINGS_HEIGHT = 480 - 60; // the screen less the header
const TABLE_HEAD = 40; // the column titles above a division
const LEGEND = 34; // the line under a conference
const GRID_TOP = 4;

// The conferences, in the order of their divisions. None in college, whose groups are conferences.
export const conferencesOf = (s?: Standings) => (s?.divisions ?? []).map((d) => d.conference).filter((c, i, all) => !!c && all.indexOf(c) === i);

// A conference's teams in playoff order, each with its place: the seed, or in the NHL "A1"
// (1st in the Atlantic), "WC1" (the first wild card) and on.
export type Placed = { row: StandingRow; tag: string };
export const seeded = (s: Standings, conference: string): Placed[] => {
  const divisions = s.divisions.filter((d) => d.conference === conference);
  const bySeed = (a: StandingRow, b: StandingRow) => (a.seed || 99) - (b.seed || 99);
  if (s.league !== "nhl") return divisions.flatMap((d) => d.rows).sort(bySeed).map((row) => ({ row, tag: row.seed ? String(row.seed) : "-" }));
  // The division with the better leader first. A division's rows are already in order.
  const ordered = [...divisions].sort((a, b) => bySeed(a.rows[0], b.rows[0]));
  const tops = ordered.flatMap((d) => d.rows.slice(0, 3).map((row, i) => ({ row, tag: `${d.name.charAt(0)}${i + 1}` })));
  const rest = ordered.flatMap((d) => d.rows.slice(3)).sort(bySeed).map((row, i) => ({ row, tag: `WC${i + 1}` }));
  return [...tops, ...rest];
};

const CLINCHED: Record<StandingRow["clinched"], string> = { bye: "Clinched a bye", division: "Won division", playoffs: "In playoffs", out: "Eliminated", "": "" };
const CLINCHED_SHORT: Record<StandingRow["clinched"], string> = { bye: "Bye", division: "Div", playoffs: "In", out: "Out", "": "" };

const favoriteStyle = (team: Team | undefined, fav: boolean) => (fav ? { background: teamShades(team?.color, team?.alt).deep } : undefined);

type Column = { title: string; width: number; value: (r: StandingRow) => string; big?: boolean };
const COLUMNS: Record<string, Column[]> = {
  nfl: [
    { title: "W-L", width: 104, value: (r) => r.record, big: true },
    { title: "PCT", width: 74, value: (r) => r.pct },
    { title: "GB", width: 54, value: (r) => r.gb },
    { title: "DIV", width: 66, value: (r) => r.div },
    { title: "CONF", width: 70, value: (r) => r.conf },
    { title: "DIFF", width: 72, value: (r) => r.diff },
    { title: "STRK", width: 62, value: (r) => r.streak },
  ],
  nba: [
    { title: "W-L", width: 104, value: (r) => r.record, big: true },
    { title: "PCT", width: 74, value: (r) => r.pct },
    { title: "GB", width: 62, value: (r) => r.gb },
    { title: "CONF", width: 74, value: (r) => r.conf },
    { title: "L10", width: 64, value: (r) => r.last10 ?? "" },
    { title: "DIFF", width: 68, value: (r) => r.diff },
    { title: "STRK", width: 62, value: (r) => r.streak },
  ],
  mlb: [
    { title: "W-L", width: 104, value: (r) => r.record, big: true },
    { title: "PCT", width: 70, value: (r) => r.pct },
    { title: "GB", width: 58, value: (r) => r.gb },
    { title: "HOME", width: 74, value: (r) => r.home ?? "" },
    { title: "L10", width: 60, value: (r) => r.last10 ?? "" },
    { title: "DIFF", width: 64, value: (r) => r.diff },
    { title: "STRK", width: 58, value: (r) => r.streak },
  ],
  "mens-college-basketball": [
    { title: "CONF", width: 88, value: (r) => r.conf, big: true },
    { title: "W-L", width: 92, value: (r) => r.record, big: true },
    { title: "PCT", width: 70, value: (r) => r.pct },
    { title: "HOME", width: 74, value: (r) => r.home ?? "" },
    { title: "AWAY", width: 74, value: (r) => r.road ?? "" },
    { title: "STRK", width: 60, value: (r) => r.streak },
  ],
  nhl: [
    { title: "GP", width: 50, value: (r) => r.gp ?? "" },
    { title: "W-L-OT", width: 126, value: (r) => r.record, big: true },
    { title: "PTS", width: 66, value: (r) => r.points ?? "", big: true },
    { title: "DIV", width: 88, value: (r) => r.div },
    { title: "L10", width: 84, value: (r) => r.last10 ?? "" },
    { title: "DIFF", width: 58, value: (r) => r.diff },
    { title: "STRK", width: 56, value: (r) => r.streak },
  ],
};
const columnsOf = (league: string) => COLUMNS[league] ?? COLUMNS.nfl;

// The most rows a division gets in one column; a bigger group (a college conference of up to
// 18) is split in two.
const ONE_COLUMN = 9;

export const DivisionTable: React.FC<{ league: string; division: StandingGroup; teams: Map<string, Team>; favs: Set<string> }> = ({ league, division, teams, favs }) => {
  if (division.rows.length > ONE_COLUMN) return <BigGroupTable division={division} teams={teams} favs={favs} />;
  const columns = columnsOf(league);
  const height = Math.floor((STANDINGS_HEIGHT - TABLE_HEAD) / Math.max(1, division.rows.length));
  // The NHL's divisions have 8 teams: rows of 47px, so a smaller logo and one line of text.
  const compact = height < 60;
  return (
    <div className="flex flex-col" style={{ height: STANDINGS_HEIGHT }}>
      <div className="shrink-0 pl-6 pr-3 flex items-center text-[18px] text-mute border-b border-line" style={{ height: TABLE_HEAD }}>
        <span className="flex-1">Team</span>
        {columns.map((c) => (
          <span key={c.title} className="shrink-0 text-center" style={{ width: c.width }}>
            {c.title}
          </span>
        ))}
      </div>
      {division.rows.map((r, i) => {
        const team = teams.get(r.abbr);
        const note = CLINCHED[r.clinched];
        return (
          <div key={r.abbr} className="shrink-0 overflow-hidden pl-6 pr-3 flex items-center border-b border-line" style={{ height, ...favoriteStyle(team, favs.has(r.abbr)) }}>
            <span className="w-[30px] shrink-0 text-[22px] text-mute">{i + 1}</span>
            <TeamLogo team={team} abbr={r.abbr} size={compact ? 38 : 58} />
            {compact ? (
              <div className="ml-3 flex-1 min-w-0 flex items-baseline">
                <span className="text-[26px] font-bold">{r.abbr}</span>
                {note && <span className={`ml-2 text-[15px] truncate ${r.clinched === "out" ? "text-mute" : "text-live"}`}>{CLINCHED_SHORT[r.clinched]}</span>}
              </div>
            ) : (
              <div className="ml-4 flex-1 min-w-0">
                <div className="text-[30px] leading-[34px] font-bold">{r.abbr}</div>
                <div className={`text-[17px] leading-[21px] truncate ${note ? (r.clinched === "out" ? "text-mute" : "text-live") : "text-white/75"}`}>{note || team?.short}</div>
              </div>
            )}
            {columns.map((c) => (
              <span key={c.title} className={`shrink-0 text-center whitespace-nowrap ${c.big ? (compact ? "text-[25px] font-bold" : "text-[28px] font-bold") : "text-[22px] text-white/90"}`} style={{ width: c.width }}>
                {c.value(r) || "-"}
              </span>
            ))}
          </div>
        );
      })}
    </div>
  );
};

// A college conference too big for one column: two, with the conference record, the overall
// record and the streak.
const BigGroupTable: React.FC<{ division: StandingGroup; teams: Map<string, Team>; favs: Set<string> }> = ({ division, teams, favs }) => {
  const half = Math.ceil(division.rows.length / 2);
  const height = Math.floor((STANDINGS_HEIGHT - TABLE_HEAD) / half);
  const head = (key: string) => (
    <div key={key} className="pl-4 pr-3 flex items-center text-[18px] text-mute">
      <span className="flex-1">Team</span>
      <span className="w-[64px] text-center">CONF</span>
      <span className="w-[72px] text-center">W-L</span>
      <span className="w-[46px] text-center">STRK</span>
    </div>
  );
  return (
    <div className="flex flex-col" style={{ height: STANDINGS_HEIGHT }}>
      <div className="shrink-0 grid border-b border-line" style={{ height: TABLE_HEAD, gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
        {[head("a"), head("b")]}
      </div>
      <div
        className="shrink-0 grid overflow-hidden"
        style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gridTemplateRows: `repeat(${half}, ${height}px)`, gridAutoFlow: "column" }}
      >
        {division.rows.map((r, i) => {
          const team = teams.get(r.abbr);
          return (
            <div key={r.abbr} className="pl-4 pr-3 flex items-center border-b border-line" style={favoriteStyle(team, favs.has(r.abbr))}>
              <span className="w-[28px] shrink-0 text-[19px] text-mute">{i + 1}</span>
              <TeamLogo team={team} abbr={r.abbr} size={30} />
              <span className="ml-2 flex-1 min-w-0 text-[22px] font-bold whitespace-nowrap overflow-hidden">{r.abbr}</span>
              <span className="w-[64px] shrink-0 text-center text-[22px] font-bold">{r.conf || "-"}</span>
              <span className="w-[72px] shrink-0 text-center text-[20px] text-white/90">{r.record}</span>
              <span className="w-[46px] shrink-0 text-center text-[18px] text-white/75">{r.streak}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// College's top poll in three columns, with how far each team moved since the last one.
export const Top25Table: React.FC<{ top25: NonNullable<Standings["top25"]>; teams: Map<string, Team>; favs: Set<string> }> = ({ top25, teams, favs }) => {
  const per = Math.ceil(top25.rows.length / 3);
  const move = (r: RankRow) => {
    if (!r.previous) return <span className="text-[16px] text-mute">NEW</span>;
    const by = r.previous - r.rank;
    if (!by) return <span className="text-mute">-</span>;
    return <span className={by > 0 ? "text-live" : "text-[#ff6b6b]"}>{by > 0 ? `▲${by}` : `▼${-by}`}</span>;
  };
  return (
    <div className="flex flex-col" style={{ height: STANDINGS_HEIGHT }}>
      <div
        className="shrink-0 grid overflow-hidden"
        style={{
          height: STANDINGS_HEIGHT - LEGEND,
          paddingTop: GRID_TOP,
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gridTemplateRows: `repeat(${per}, ${Math.floor((STANDINGS_HEIGHT - LEGEND - GRID_TOP) / Math.max(1, per))}px)`,
          gridAutoFlow: "column",
        }}
      >
        {top25.rows.map((r) => {
          const team = teams.get(r.abbr);
          return (
            <div key={r.abbr} className="pl-3 pr-3 flex items-center text-[20px]" style={favoriteStyle(team, favs.has(r.abbr))}>
              <span className="w-[30px] shrink-0 text-mute">{r.rank}</span>
              <TeamLogo team={team} abbr={r.abbr} size={28} />
              <span className="ml-2 w-[70px] shrink-0 text-[21px] font-bold whitespace-nowrap overflow-hidden">{r.abbr}</span>
              <span className="w-[58px] shrink-0 whitespace-nowrap">{r.record}</span>
              <span className="flex-1 text-right text-[17px] whitespace-nowrap">{move(r)}</span>
            </div>
          );
        })}
      </div>
      <div className="shrink-0 pl-4 pr-3 flex items-center text-[17px] text-mute whitespace-nowrap overflow-hidden" style={{ height: LEGEND }}>
        Arrows: places moved since the last {top25.title}. NEW: not ranked last time.
      </div>
    </div>
  );
};

// NFL: one favorite's playoff race. Left, ESPN's chances round by round; right, its place now
// and the games it has left, with each opponent's record and its own chance.
export const RaceTable: React.FC<{ standings: Standings; race: Race; teams: Map<string, Team> }> = ({ standings, race, teams }) => {
  const c = standings.chances?.[race.abbr];
  const division = standings.divisions.find((d) => d.rows.some((r) => r.abbr === race.abbr));
  const row = division?.rows.find((r) => r.abbr === race.abbr);
  const conf = division?.conference ?? "";
  const rowOf = (abbr: string) => standings.divisions.flatMap((d) => d.rows).find((r) => r.abbr === abbr);
  const steps: [string, number | undefined][] = [
    ["Make the playoffs", c?.playoffs],
    [`Win the ${division?.name ?? "division"}`, c?.division],
    ["Divisional round", c?.divRound],
    [`${conf} title game`, c?.confGame],
    ["Reach the Super Bowl", c?.superBowl],
    ["Win the Super Bowl", c?.title],
  ];
  const stepHeight = Math.floor((STANDINGS_HEIGHT - 16) / steps.length);
  const games = race.left.slice(0, 4);
  const seed = row?.seed ? `${row.seed}${["th", "st", "nd", "rd"][row.seed] ?? "th"} seed in the ${conf}` : "";
  return (
    <div className="flex" style={{ height: STANDINGS_HEIGHT }}>
      <div className="w-[400px] shrink-0 pl-6 pr-5 pt-2 border-r border-line">
        {steps.map(([label, n]) => (
          <div key={label} className="flex flex-col justify-center" style={{ height: stepHeight }}>
            <div className="flex items-baseline justify-between">
              <span className="min-w-0 text-[21px] text-white/85 whitespace-nowrap overflow-hidden">{label}</span>
              <span className="ml-3 shrink-0 text-[30px] leading-[34px] font-bold">{chanceText(n)}</span>
            </div>
            <div className="mt-[4px] h-[6px] rounded-full bg-white/15 overflow-hidden">
              <div className="h-full rounded-full bg-white/85" style={{ width: `${Math.max(0, Math.min(100, n ?? 0))}%` }} />
            </div>
          </div>
        ))}
      </div>
      <div className="flex-1 min-w-0 pl-4 pr-2 pt-3 flex flex-col overflow-hidden">
        <div className="text-[22px] leading-[28px] font-bold whitespace-nowrap">{[row?.record, seed].filter(Boolean).join(" · ")}</div>
        <div className="mt-2 mb-1 text-[18px] text-mute">{games.length ? "Games left" : "No regular-season games left"}</div>
        {games.map((g) => {
          const opp = rowOf(g.opp);
          return (
            <div key={g.day + g.opp} className="flex items-center border-b border-line" style={{ height: 76 }}>
              {/* 328px across. The chance has a column of its own that never shrinks: the Car Thing's
                  font (Circular) is wider than a PC's, so the record is what gives way. */}
              <div className="w-[90px] shrink-0 text-[17px] leading-[21px] text-white/80 whitespace-nowrap overflow-hidden">
                <div>{g.day}</div>
                <div>{g.home ? "Home" : "Away"}</div>
              </div>
              <TeamLogo team={teams.get(g.opp)} abbr={g.opp} size={34} />
              <span className="ml-2 w-[60px] shrink-0 text-[22px] font-bold whitespace-nowrap overflow-hidden">{g.opp}</span>
              <span className="flex-1 min-w-0 text-[19px] text-white/90 whitespace-nowrap overflow-hidden">{opp?.record ?? ""}</span>
              <span className="w-[78px] shrink-0 text-right text-[22px] font-bold whitespace-nowrap">{chanceText(standings.chances?.[g.opp]?.playoffs)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

const LEGENDS: Record<string, (s: Standings) => string> = {
  mlb: (s) => `Top ${s.playoffSpots} make the playoffs: 3 division winners, then 3 wild cards. Div: won the division. Bye: top 2.`,
  nfl: (s) =>
    s.chances
      ? `Top ${s.playoffSpots} get in. %: ESPN's chance to get in. Div: won the division. Bye: top seed.`
      : `Top ${s.playoffSpots} make the playoffs. Div: won the division. In: clinched a spot. Bye: first-round bye.`,
  nba: (s) => `Top ${s.playoffSpots} make the playoffs, ${s.playoffSpots + 1}-${s.playIn} play in for the last spots. In: clinched a spot.`,
  nhl: () => "Left: in the playoffs, the top 3 of each division and 2 wild cards (WC). Right: chasing a wild card.",
};

// Two columns in playoff order, a line under the last team in (and in the NBA a dashed one
// under the last in the play-in).
export const ConferenceTable: React.FC<{ standings: Standings; conference: string; teams: Map<string, Team>; favs: Set<string> }> = ({ standings, conference, teams, favs }) => {
  const rows = seeded(standings, conference);
  const half = Math.ceil(rows.length / 2);
  const nhl = standings.league === "nhl";
  const spots = standings.playoffSpots;
  return (
    <div className="flex flex-col" style={{ height: STANDINGS_HEIGHT }}>
      <div
        className="shrink-0 grid overflow-hidden"
        style={{
          height: STANDINGS_HEIGHT - LEGEND,
          paddingTop: GRID_TOP,
          gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
          gridTemplateRows: `repeat(${half}, ${Math.floor((STANDINGS_HEIGHT - LEGEND - GRID_TOP) / Math.max(1, half))}px)`,
          gridAutoFlow: "column",
        }}
      >
        {rows.map(({ row: r, tag }, i) => {
          const team = teams.get(r.abbr);
          const short = CLINCHED_SHORT[r.clinched];
          // In the NHL the 8 who are in fill the left column, so no line is needed there.
          const line = !nhl && i === spots - 1 ? "border-b-2 border-white/60" : standings.playIn && i === standings.playIn - 1 ? "border-b-2 border-dashed border-white/40" : "";
          return (
            <div key={r.abbr} className={`pl-5 pr-4 flex items-center text-[22px] ${line}`} style={favoriteStyle(team, favs.has(r.abbr))}>
              <span className={`${nhl ? "w-[54px]" : "w-[36px]"} shrink-0 text-mute ${nhl ? "text-[18px]" : ""}`}>{tag}</span>
              <TeamLogo team={team} abbr={r.abbr} size={34} />
              <span className="ml-3 w-[68px] shrink-0 text-[24px] font-bold">{r.abbr}</span>
              <span className={`${nhl ? "w-[80px] text-[20px]" : "w-[86px]"} shrink-0 font-bold`}>{r.record}</span>
              {nhl && <span className="w-[44px] shrink-0 font-bold">{r.points}</span>}
              {/* NFL: the chance of making the playoffs instead of the streak. */}
              {standings.chances ? (
                <span className={`w-[64px] shrink-0 text-[20px] font-bold ${(standings.chances[r.abbr]?.playoffs ?? 0) < 1 ? "text-mute" : ""}`}>
                  {chanceText(standings.chances[r.abbr]?.playoffs)}
                </span>
              ) : (
                <span className="w-[56px] shrink-0 text-[19px] text-white/75">{r.streak}</span>
              )}
              {short && (
                <span className={`!ml-auto px-2 rounded-md text-[16px] leading-[24px] ${r.clinched === "out" ? "bg-white/10 text-mute" : "bg-white/20"}`}>{short}</span>
              )}
            </div>
          );
        })}
      </div>
      <div className="shrink-0 pl-5 pr-3 flex items-center text-[17px] text-mute whitespace-nowrap overflow-hidden" style={{ height: LEGEND }}>
        {(LEGENDS[standings.league] ?? LEGENDS.nfl)(standings)}
      </div>
    </div>
  );
};
