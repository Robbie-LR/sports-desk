// Season odds: the overview's rows, and the full page behind each one.
import React from "react";
import { OddsEntry, OddsList, SeasonOdds, Team } from "../shared/nfl";
import { Tap, TeamLogo } from "./ui";
import { teamShades } from "./teamColor";

// One row of the overview: the favorite teams' own odds, the division winners, or one bet.
export type OddsRow = { key: string; title: string; list?: OddsList };
export const oddsRows = (odds: SeasonOdds | undefined, favorites: string[]): OddsRow[] => {
  if (!odds?.lists.length) return [];
  return [
    ...(favorites.length ? [{ key: "teams", title: "My teams" }] : []),
    { key: "divisions", title: "Division winners" },
    ...odds.lists.map((list) => ({ key: list.key, title: list.title, list })),
  ];
};

// The dial flips through these. Every row has one page, except My teams when there are
// more favorites than fit.
export type OddsPage = { row: number; part: number };
const TEAMS_PER_PAGE = 6;
export const oddsPages = (rows: OddsRow[], favorites: string[]): OddsPage[] =>
  rows.flatMap((r, row) => {
    const parts = r.key === "teams" ? Math.ceil(favorites.length / TEAMS_PER_PAGE) : 1;
    return Array.from({ length: parts }, (_, part) => ({ row, part }));
  });

type Teams = Map<string, Team>;
const deepOf = (t?: Team) => teamShades(t?.color, t?.alt).deep;

const MAX_LOGOS = 7;
export const OddsOverviewRow: React.FC<{ row: OddsRow; teams: Teams; favorites: string[]; selected: boolean; onClick: () => void }> = ({
  row,
  teams,
  favorites,
  selected,
  onClick,
}) => {
  const top = row.list?.entries[0];
  return (
    <Tap selected={selected} onClick={onClick} className="h-[70px] pl-6 pr-3 flex items-center border-b border-line">
      <span className="text-[22px] text-mute w-[232px] shrink-0">{row.title}</span>
      {row.key === "teams" && (
        <div className="flex items-center space-x-3">
          {favorites.slice(0, MAX_LOGOS).map((abbr) => (
            <TeamLogo key={abbr} team={teams.get(abbr)} abbr={abbr} size={46} />
          ))}
          {favorites.length > MAX_LOGOS && <span className="text-[22px] text-mute">+{favorites.length - MAX_LOGOS}</span>}
        </div>
      )}
      {row.key === "divisions" && <span className="text-[24px]">All 8 divisions</span>}
      {row.list?.partial && <span className="text-[22px] text-mute">Favorite's odds not posted</span>}
      {top && !row.list?.partial && (
        <>
          <TeamLogo team={teams.get(top.abbr)} abbr={top.abbr} size={46} />
          <span className="ml-5 text-[28px] font-bold truncate">{top.player ?? teams.get(top.abbr)?.short ?? top.abbr}</span>
          <span className="!ml-auto pl-4 text-[34px] font-bold">{top.odds}</span>
        </>
      )}
    </Tap>
  );
};

// Every bet on each favorite team, side by side.
const COLUMNS = ["Division", "Conference", "Super Bowl", "Playoffs", "Best record"];
const MyTeams: React.FC<{ odds: SeasonOdds; teams: Teams; favorites: string[] }> = ({ odds, teams, favorites }) => {
  const cells = (abbr: string): string[] => {
    const inList = (entries: OddsEntry[] | undefined) => entries?.find((e) => e.abbr === abbr)?.odds;
    const list = (key: string) => inList(odds.lists.find((l) => l.key === key)?.entries);
    const settled = odds.settled[abbr];
    const out = settled === "out" ? "Out" : undefined;
    return [
      settled === "division" ? "Won" : out ?? inList(odds.divisions.find((d) => inList(d.entries))?.entries),
      out ?? list("afc") ?? list("nfc"),
      out ?? list("superbowl"),
      settled === "division" || settled === "playoffs" ? "In" : out ?? list("playoffs"),
      list("record"),
    ].map((v) => v ?? "-");
  };
  return (
    <div className="flex-1 flex flex-col">
      <div className="h-[36px] shrink-0 pl-[168px] pr-3 flex items-center text-[18px] text-mute">
        {COLUMNS.map((c) => (
          <span key={c} className="flex-1 text-right whitespace-nowrap">
            {c}
          </span>
        ))}
      </div>
      {favorites.map((abbr) => (
        <div
          key={abbr}
          className="h-[64px] shrink-0 pl-6 pr-3 flex items-center border-b border-line"
          style={{ background: deepOf(teams.get(abbr)) }}
        >
          <div className="w-[144px] shrink-0 flex items-center">
            <TeamLogo team={teams.get(abbr)} abbr={abbr} size={46} />
            <span className="ml-3 text-[26px] font-bold">{abbr}</span>
          </div>
          {cells(abbr).map((v, i) => (
            <span key={COLUMNS[i]} className={`flex-1 text-right text-[24px] ${/\d/.test(v) ? "font-bold" : "text-white/75"}`}>
              {v}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
};

// All eight divisions: AFC on the left, NFC on the right.
const Divisions: React.FC<{ odds: SeasonOdds; teams: Teams; favs: Set<string> }> = ({ odds, teams, favs }) => (
  <div className="flex-1 grid" style={{ gridTemplateColumns: "1fr 1fr", gridTemplateRows: "repeat(4, 1fr)", gridAutoFlow: "column" }}>
    {odds.divisions.map((d) => (
      <div key={d.name} className="pl-6 pr-1 flex flex-col justify-center border-b border-line">
        <div className="text-[18px] leading-[24px] text-mute whitespace-nowrap">
          <span className="text-white">{d.name}</span>
          {d.note && <span className="ml-3">{d.note}</span>}
        </div>
        {d.entries.length > 0 && (
          <div className="mt-1 flex -ml-2">
            {d.entries.map((e) => (
              <div
                key={e.abbr}
                className="w-[86px] px-2 py-[2px] rounded"
                style={favs.has(e.abbr) ? { background: teamShades(teams.get(e.abbr)?.color, teams.get(e.abbr)?.alt).bright } : undefined}
              >
                <div className="text-[22px] leading-[26px] font-bold">{e.abbr}</div>
                <div className="text-[19px] leading-[23px] text-white/75">{e.odds}</div>
              </div>
            ))}
          </div>
        )}
      </div>
    ))}
  </div>
);

// One bet in full, in as many columns as it takes to fit without scrolling.
const FullList: React.FC<{ list: OddsList; teams: Teams; favs: Set<string> }> = ({ list, teams, favs }) => {
  const n = list.entries.length;
  const cols = n <= 10 ? 1 : n <= 20 ? 2 : 3;
  const rows = Math.max(10, Math.ceil(n / cols));
  const name = (e: OddsEntry) => {
    const t = teams.get(e.abbr);
    return e.player ?? (cols === 1 ? t?.name : cols === 2 ? t?.short : undefined) ?? e.abbr;
  };
  return (
    <div
      className="flex-1 grid"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, 1fr)`, gridAutoFlow: "column" }}
    >
      {list.entries.map((e, i) => (
        <div
          key={i}
          className={`pr-3 flex items-center text-[23px] ${cols === 1 ? "pl-6" : "pl-4"}`}
          style={favs.has(e.abbr) ? { background: deepOf(teams.get(e.abbr)) } : undefined}
        >
          <TeamLogo team={teams.get(e.abbr)} abbr={e.abbr} size={34} />
          <span className={`font-bold truncate ${cols === 1 ? "ml-4" : "ml-3"}`}>{name(e)}</span>
          {e.player && <span className="ml-3 text-[20px] text-mute">{e.abbr}</span>}
          <span className={`!ml-auto pl-2 font-bold ${cols === 1 ? "text-[26px]" : "text-[22px]"}`}>{e.odds}</span>
        </div>
      ))}
    </div>
  );
};

export const OddsPageView: React.FC<{ row: OddsRow; part: number; odds: SeasonOdds; teams: Teams; favorites: string[]; favs: Set<string> }> = ({
  row,
  part,
  odds,
  teams,
  favorites,
  favs,
}) => {
  if (row.list) return <FullList list={row.list} teams={teams} favs={favs} />;
  if (row.key === "divisions") return <Divisions odds={odds} teams={teams} favs={favs} />;
  return <MyTeams odds={odds} teams={teams} favorites={favorites.slice(part * TEAMS_PER_PAGE, (part + 1) * TEAMS_PER_PAGE)} />;
};
