// The standings screen (NFL, NBA, NHL): one division with its numbers, or a whole conference by
// playoff place. The dial goes through the divisions or the conferences, a press switches
// between the two. The columns and the playoff format are the league's:
//   NFL: 7 per conference by seed.
//   NBA: 6 by seed, then 7-10 in the play-in.
//   NHL: the top 3 of each division and 2 wild cards; the left column is the 8 who are in.
import React from "react";
import type { StandingGroup, StandingRow, Standings, Team } from "../shared/types";
import { TeamLogo } from "./ui";
import { teamShades } from "./teamColor";

export type StandingsView = "division" | "conference";

// Everything here is sized in pixels: Chromium 69 on the Car Thing doesn't share out a height
// through nested flex boxes, so rows sized with flex-1 ran off the bottom of the screen.
export const STANDINGS_HEIGHT = 480 - 60; // the screen less the header
const TABLE_HEAD = 40; // the column titles above a division
const LEGEND = 34; // the line under a conference
const GRID_TOP = 4;

// The conferences, in the order of their divisions.
export const conferencesOf = (s?: Standings) => (s?.divisions ?? []).map((d) => d.conference).filter((c, i, all) => all.indexOf(c) === i);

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

export const DivisionTable: React.FC<{ league: string; division: StandingGroup; teams: Map<string, Team>; favs: Set<string> }> = ({ league, division, teams, favs }) => {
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

const LEGENDS: Record<string, (s: Standings) => string> = {
  nfl: (s) => `Top ${s.playoffSpots} make the playoffs. Div: won the division. In: clinched a spot. Bye: first-round bye.`,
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
              <span className="w-[56px] shrink-0 text-[19px] text-white/75">{r.streak}</span>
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
