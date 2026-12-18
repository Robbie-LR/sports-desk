// The standings screen (NFL): one division with its numbers, or a whole conference by playoff
// seed. The dial goes through the divisions or the conferences, a press switches between the two.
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

// A conference's teams by seed.
export const seeded = (s: Standings, conference: string): StandingRow[] =>
  s.divisions
    .filter((d) => d.conference === conference)
    .flatMap((d) => d.rows)
    .sort((a, b) => (a.seed || 99) - (b.seed || 99));

const CLINCHED: Record<StandingRow["clinched"], string> = { bye: "Clinched a bye", division: "Won division", playoffs: "In playoffs", out: "Eliminated", "": "" };
const CLINCHED_SHORT: Record<StandingRow["clinched"], string> = { bye: "Bye", division: "Div", playoffs: "In", out: "Out", "": "" };

const favoriteStyle = (team: Team | undefined, fav: boolean) => (fav ? { background: teamShades(team?.color, team?.alt).deep } : undefined);

const COLUMNS: { title: string; width: number; value: (r: StandingRow) => string; big?: boolean }[] = [
  { title: "W-L", width: 104, value: (r) => r.record, big: true },
  { title: "PCT", width: 74, value: (r) => r.pct },
  { title: "GB", width: 54, value: (r) => r.gb },
  { title: "DIV", width: 66, value: (r) => r.div },
  { title: "CONF", width: 70, value: (r) => r.conf },
  { title: "DIFF", width: 72, value: (r) => r.diff },
  { title: "STRK", width: 62, value: (r) => r.streak },
];

export const DivisionTable: React.FC<{ division: StandingGroup; teams: Map<string, Team>; favs: Set<string> }> = ({ division, teams, favs }) => (
  <div className="flex flex-col" style={{ height: STANDINGS_HEIGHT }}>
    <div className="shrink-0 pl-6 pr-3 flex items-center text-[18px] text-mute border-b border-line" style={{ height: TABLE_HEAD }}>
      <span className="flex-1">Team</span>
      {COLUMNS.map((c) => (
        <span key={c.title} className="shrink-0 text-center" style={{ width: c.width }}>
          {c.title}
        </span>
      ))}
    </div>
    {division.rows.map((r, i) => {
      const team = teams.get(r.abbr);
      const note = CLINCHED[r.clinched];
      return (
        <div
          key={r.abbr}
          className="shrink-0 overflow-hidden pl-6 pr-3 flex items-center border-b border-line"
          style={{ height: Math.floor((STANDINGS_HEIGHT - TABLE_HEAD) / Math.max(1, division.rows.length)), ...favoriteStyle(team, favs.has(r.abbr)) }}
        >
          <span className="w-[30px] shrink-0 text-[22px] text-mute">{i + 1}</span>
          <TeamLogo team={team} abbr={r.abbr} size={58} />
          <div className="ml-4 flex-1 min-w-0">
            <div className="text-[30px] leading-[34px] font-bold">{r.abbr}</div>
            <div className={`text-[17px] leading-[21px] truncate ${note ? (r.clinched === "out" ? "text-mute" : "text-live") : "text-white/75"}`}>{note || team?.short}</div>
          </div>
          {COLUMNS.map((c) => (
            <span key={c.title} className={`shrink-0 text-center whitespace-nowrap ${c.big ? "text-[28px] font-bold" : "text-[23px] text-white/90"}`} style={{ width: c.width }}>
              {c.value(r) || "-"}
            </span>
          ))}
        </div>
      );
    })}
  </div>
);

// Two columns of seeds, the top ones above the line making the playoffs.
export const ConferenceTable: React.FC<{ rows: StandingRow[]; spots: number; teams: Map<string, Team>; favs: Set<string> }> = ({ rows, spots, teams, favs }) => {
  const half = Math.ceil(rows.length / 2);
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
        {rows.map((r, i) => {
          const team = teams.get(r.abbr);
          const short = CLINCHED_SHORT[r.clinched];
          return (
            <div
              key={r.abbr}
              className={`pl-5 pr-4 flex items-center text-[22px] ${i === spots - 1 ? "border-b-2 border-white/60" : ""}`}
              style={favoriteStyle(team, favs.has(r.abbr))}
            >
              <span className="w-[36px] shrink-0 text-mute">{r.seed || "-"}</span>
              <TeamLogo team={team} abbr={r.abbr} size={34} />
              <span className="ml-3 w-[68px] shrink-0 text-[24px] font-bold">{r.abbr}</span>
              <span className="w-[86px] shrink-0 font-bold">{r.record}</span>
              <span className="w-[56px] shrink-0 text-[19px] text-white/75">{r.streak}</span>
              {short && (
                <span className={`!ml-auto px-2 rounded-md text-[16px] leading-[24px] ${r.clinched === "out" ? "bg-white/10 text-mute" : "bg-white/20"}`}>{short}</span>
              )}
            </div>
          );
        })}
      </div>
      <div className="shrink-0 pl-5 pr-3 flex items-center text-[17px] text-mute whitespace-nowrap overflow-hidden" style={{ height: LEGEND }}>
        Top {spots} make the playoffs. Div: won the division. In: clinched a spot. Bye: first-round bye.
      </div>
    </div>
  );
};
