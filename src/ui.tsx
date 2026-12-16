// Building blocks shared by the screens, in the "Game Day" style: team color fills
// the main panel, everything else sits on near-black with no boxes.
// Sized for the Car Thing's 800x480 display: text is never smaller than 18px.
//
// Two rules for the Car Thing's browser (Chrome 69):
//  - `gap` does nothing on flex boxes, only on grids. Use space-x-*/space-y-*.
//    Those set a margin on each child, so a child that needs ml-auto uses !ml-auto.
//  - Content inside a <button> is sized too narrow, so tappable areas use <Tap>.
import React, { useState } from "react";
import { DeskThing } from "@deskthing/client";
import type { Slide } from "../shared/slides";
import type { Game, GameSide, LeaderList, LeagueInfo, SideStat, Team, TeamGroup } from "../shared/types";
import { fitSize, textWidth } from "./fit";
import { blendShades, matchupPair, teamShades } from "./teamColor";

export const TEAM_ROTATE_MS = 30_000; // how long each favorite team stays on home

export const wrap = (i: number, n: number) => (n > 0 ? ((i % n) + n) % n : 0);
export const clamp = (i: number, n: number) => Math.max(0, Math.min(n - 1, i));

// The Car Thing's dial overhangs the screen. Measured on the device: it hides the
// last 48px on the right, from 40px to 280px down. So content stops 48px short of
// the edge, except on home, where the two stat tiles sit below the dial.
// `bleed` is for screens that place their own content around the dial.
export const Shell: React.FC<{ children: React.ReactNode; bleed?: boolean }> = ({ children, bleed }) => (
  <div className={`w-screen h-screen bg-ink text-white flex flex-col overflow-hidden select-none font-sans ${bleed ? "" : "pr-[48px]"}`}>
    {children}
  </div>
);

export const Header: React.FC<{ title: string; right?: React.ReactNode }> = ({ title, right }) => (
  <div className="h-[60px] shrink-0 flex items-center justify-between pl-6 pr-3 border-b border-line">
    <span className="text-[28px] font-bold">{title}</span>
    <div className="text-[20px] text-mute flex items-center space-x-5">{right}</div>
  </div>
);

// Anything that can be tapped or highlighted with the dial.
export const Tap: React.FC<React.HTMLAttributes<HTMLDivElement> & { selected?: boolean }> = ({
  selected,
  className = "",
  ...rest
}) => <div role="button" className={`${selected ? "dial-focus" : ""} ${className}`} {...rest} />;

// Small logos are asked for at half the size. A busy Saturday in college has close to 200 of
// them in one list, which at full size is more than the Car Thing's memory can take.
const sized = (src: string, size: number) => (size <= 60 ? src.replace("w=200&h=200", "w=100&h=100") : src);

// A logo, loaded through DeskThing's image proxy because the Car Thing itself has no
// internet access. Shows `fallback` if it hasn't loaded (or fails).
const Logo: React.FC<{ src?: string; alt: string; size: number; fallback: React.ReactNode }> = ({ src, alt, size, fallback }) => {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <>{fallback}</>;
  return (
    <img
      src={DeskThing.useProxy(sized(src, size))}
      alt={alt}
      className="shrink-0"
      style={{ width: size, height: size, objectFit: "contain" }}
      onError={() => setFailed(true)}
      draggable={false}
    />
  );
};

export const TeamLogo: React.FC<{ team?: Team; abbr: string; size: number }> = ({ team, abbr, size }) => (
  <Logo
    src={team?.logo}
    alt={abbr}
    size={size}
    fallback={
      <div
        className="rounded-full flex items-center justify-center font-bold text-white shrink-0"
        style={{ width: size, height: size, background: `#${team?.color ?? "444444"}`, fontSize: size * 0.32 }}
      >
        {abbr === "TBD" ? "?" : abbr}
      </div>
    }
  />
);

// All my teams has no logo of its own, so it gets a star.
export const LeagueLogo: React.FC<{ league: LeagueInfo; size: number }> = ({ league, size }) =>
  league.logo ? (
    <Logo src={league.logo} alt={league.name} size={size} fallback={<span className="font-bold">{league.short}</span>} />
  ) : (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="currentColor" className="shrink-0">
      <path d="M12 1.8l3.15 6.5 7.15 1-5.2 4.95 1.27 7.1L12 17.95 5.63 21.35l1.27-7.1L1.7 9.3l7.15-1z" />
    </svg>
  );

// Without a fallback, as the conference's name is right below.
const GroupLogo: React.FC<{ group: TeamGroup; size: number }> = ({ group, size }) => {
  const logo = (s: number) => <Logo src={group.logo} alt={group.name} size={s} fallback={<div style={{ height: s }} />} />;
  if (!group.onWhite) return logo(size);
  return (
    <div className="rounded-full bg-white flex items-center justify-center" style={{ width: size, height: size }}>
      {logo(size * 0.76)}
    </div>
  );
};

// The team picker's first page: the conferences, all on one screen. Football has 11 of them,
// basketball 32.
export const GroupTiles: React.FC<{
  groups: TeamGroup[];
  selected: number;
  picked: (g: TeamGroup) => number;
  onPick: (i: number) => void;
}> = ({ groups, selected, picked, onPick }) => {
  const many = groups.length > 12;
  return (
    <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${many ? 6 : 4}, minmax(0, 1fr))`, gridAutoRows: "1fr" }}>
      {groups.map((g, i) => {
        const n = picked(g);
        return (
          <Tap
            key={g.name}
            selected={i === selected}
            onClick={() => onPick(i)}
            className={`relative flex flex-col items-center justify-center ${n ? "bg-line" : ""}`}
          >
            {many ? (
              <>
                {g.logo && <GroupLogo group={g} size={38} />}
                <span className={`whitespace-nowrap ${g.logo ? "text-[18px] leading-[22px]" : "text-[22px] font-bold"}`}>{g.name.replace("Mountain", "Mtn.")}</span>
                {n > 0 && <span className="absolute top-[5px] right-[9px] text-[18px] leading-[22px] font-bold">{n}</span>}
              </>
            ) : (
              <>
                <GroupLogo group={g} size={72} />
                <span className="mt-1 text-[20px] leading-[25px] font-bold">{g.name}</span>
                <span className="text-[18px] leading-[22px] text-mute">{n ? `${n} picked` : `${g.teams.length} teams`}</span>
              </>
            )}
          </Tap>
        );
      })}
    </div>
  );
};

// The leagues as tiles on one screen, to open one or to choose its teams.
export const LeagueTiles: React.FC<{
  title: string;
  right?: string;
  leagues: LeagueInfo[];
  selected: number;
  current?: string; // key of the one that is open
  note?: (key: string) => string; // a line under the name
  onPick: (key: string) => void;
}> = ({ title, right, leagues, selected, current, note, onPick }) => {
  const n = leagues.length;
  const cols = n <= 3 ? n : n === 4 ? 2 : n <= 6 ? 3 : 4;
  const big = n <= 3; // one row
  const narrow = cols === 4; // long names take two lines, so all get that height to keep the logos level
  return (
    <Shell>
      <Header title={title} right={right} />
      <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: "1fr" }}>
        {leagues.map((l, i) => (
          <Tap
            key={l.key}
            selected={i === selected}
            onClick={() => onPick(l.key)}
            className={`flex flex-col items-center justify-center ${l.key === current ? "bg-line" : ""}`}
          >
            <LeagueLogo league={l} size={big ? 150 : 112} />
            <span className={`font-bold text-center ${big ? "mt-5 text-[30px] leading-[36px]" : "mt-3 text-[26px] leading-[32px]"} ${narrow ? "h-[64px] px-2" : ""}`}>{l.name}</span>
            {note && <span className="mt-1 text-[20px] leading-[25px] text-mute">{note(l.key)}</span>}
          </Tap>
        ))}
      </div>
    </Shell>
  );
};

// ---------- text helpers ----------

// "CHI -16.5 · O/U 39.5", and on the full-screen panel both moneylines as well. In hockey the
// line already is the favorite's.
const oddsText = (g: Game, wide?: boolean) => {
  if (!g.odds) return "";
  const { line, total, awayMl, homeMl } = g.odds;
  return [
    line,
    total && `O/U ${total}`,
    wide && awayMl && homeMl && [`${g.away.abbr} ${awayMl}`, `${g.home.abbr} ${homeMl}`].filter((x) => x !== line).join(", "),
  ]
    .filter(Boolean)
    .join(" · ");
};

// "CFP quarterfinal, Fiesta Bowl" where there is room, "CFP quarterfinal" where there isn't.
const shortNote = (g: Game) => g.note.split(", ")[0];

// A team's abbreviation, with its ranking in front if it has one: "12 BOIS".
const Abbr: React.FC<{ side: GameSide }> = ({ side }) => (
  <>
    {side.rank && (
      <span className="mr-[6px] font-normal text-white/75" style={{ fontSize: "0.74em" }}>
        {side.rank}
      </span>
    )}
    {side.abbr}
  </>
);

const hasLost = (g: Game, s: GameSide) =>
  g.state === "post" && Number(s.score) < Number((s === g.home ? g.away : g.home).score);

// ---------- the team panel ----------

// Away and home side by side, one block per category: the team's number on the first line,
// its top player on the second.
const StatTable: React.FC<{ game: Game; wide?: boolean }> = ({ game, wide }) => {
  const total = (s: SideStat) => s.total || "-";
  const player = (s: SideStat) => (
    <div className="flex min-w-0 space-x-2">
      <span className="font-bold truncate">{s.player}</span>
      <span className="shrink-0 text-white/75">{wide ? s.long : s.text}</span>
    </div>
  );
  return (
    <div className={wide ? "space-y-[6px]" : "space-y-2"}>
      {game.stats.map((s) => (
        <div key={s.label}>
          <div className={`flex items-baseline justify-between ${wide ? "leading-[30px]" : "leading-[26px]"}`}>
            <span className={`w-[90px] font-bold ${wide ? "text-[28px]" : "text-[23px]"}`}>{total(s.away)}</span>
            <span className={`text-white/75 ${wide ? "text-[20px]" : "text-[18px]"}`}>{s.label}</span>
            <span className={`w-[90px] text-right font-bold ${wide ? "text-[28px]" : "text-[23px]"}`}>{total(s.home)}</span>
          </div>
          <div className={`flex justify-between space-x-3 ${wide ? "text-[20px] leading-[25px]" : "text-[18px] leading-[23px]"}`}>
            {player(s.away)}
            {player(s.home)}
          </div>
        </div>
      ))}
    </div>
  );
};

const shadesOf = (t?: Team) => teamShades(t?.color, t?.alt);

// The colors behind a game: both teams', blended. Similar ones are told apart by matchupPair.
export const gameShades = (game: Game, teams: Map<string, Team>) =>
  blendShades(matchupPair(teams.get(game.away.abbr), teams.get(game.home.abbr)));

const MAX_DOTS = 8; // with more teams than this, say "3 of 17" instead

// The teams that aren't playing, sized to fill the panel: usually 2 to 6 on bye.
const OffTeams: React.FC<{ off: Team[]; wide?: boolean }> = ({ off, wide }) => {
  const n = off.length;
  const cols = wide ? (n <= 4 ? n : n <= 6 ? 3 : 8) : n <= 2 ? n : n <= 4 ? 2 : n <= 6 ? 3 : 6;
  const size = wide ? (n <= 4 ? 136 : n <= 6 ? 112 : 50) : n <= 2 ? 136 : n <= 4 ? 112 : n <= 6 ? 96 : 42;
  const small = n > 6;
  return (
    <div className="flex-1 grid items-center" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }}>
      {off.map((t) => (
        <div key={t.abbr} className="flex flex-col items-center">
          <TeamLogo team={t} abbr={t.abbr} size={size} />
          <span className={small ? "text-[18px] leading-[22px]" : "mt-2 text-[26px] leading-[30px] font-bold"}>{t.abbr}</span>
        </div>
      ))}
    </div>
  );
};

// Both scores. Three digits each, as in basketball, need smaller ones to fit.
const Scores: React.FC<{ game: Game; wide?: boolean }> = ({ game, wide }) => {
  const long = game.away.score.length + game.home.score.length > 4;
  const size = wide
    ? long
      ? "text-[86px] leading-[108px] tracking-[-4px]"
      : "text-[104px] leading-[108px] tracking-[-4px]"
    : long
      ? "text-[56px] leading-[84px] tracking-[-2px]"
      : "text-[76px] leading-[84px] tracking-[-3px]";
  const score = (s: GameSide) => <span className={hasLost(game, s) ? "opacity-60" : ""}>{s.score}</span>;
  return (
    <div className={`flex items-center font-bold ${size}`}>
      {score(game.away)}
      <span className={`rounded bg-white/40 ${wide ? "w-[34px] h-[7px] mx-6" : "w-[22px] h-[5px] mx-3"}`} />
      {score(game.home)}
    </div>
  );
};

// One game on its team's colors, or the teams that aren't playing. `wide` is the full-screen version.
export const TeamPanel: React.FC<{
  slide: Slide;
  teams: Map<string, Team>;
  period: string; // e.g. "Week 14"
  periodPicked: boolean; // true if that isn't the current one
  count: number;
  index: number;
  wide?: boolean;
  corner?: React.ReactNode; // replaces the period in the top right, unless another one is picked
}> = ({ slide: { game, next, off = [], bye }, teams, period, periodPicked, count, index, wide, corner }) => {
  const side = (s: GameSide) => (
    <div className={`flex flex-col items-center ${wide ? "w-[160px]" : "w-[92px]"}`}>
      <TeamLogo team={teams.get(s.abbr)} abbr={s.abbr} size={wide ? 92 : 80} />
      <span className={`mt-1 font-bold whitespace-nowrap ${wide ? "text-[28px] leading-[32px]" : "text-[25px] leading-[29px]"}`}>
        <Abbr side={s} />
      </span>
      <span className={`text-white/75 ${wide ? "text-[20px] leading-[23px]" : "text-[18px] leading-[21px]"}`}>{s.record}</span>
    </div>
  );
  const odds = game ? oddsText(game, wide) : "";
  const note = !!game?.note && (
    <span
      className={`truncate text-center text-white/75 ${wide ? "max-w-[370px] text-[22px] leading-[28px]" : "max-w-[240px] text-[18px] leading-[23px]"}`}
    >
      {game.note}
    </span>
  );
  const status = game ? (next ? "Next game" : game.state === "pre" ? "Upcoming" : game.detail) : bye ? "On bye" : "Not playing";

  return (
    <div
      className={`fade-in w-full h-full flex flex-col justify-between ${wide ? "pl-9 pr-[64px] py-5" : "px-6 py-5"}`}
      style={{ background: (game ? gameShades(game, teams) : shadesOf()).gradient }}
    >
      <div className={`flex items-center justify-between font-bold ${wide ? "text-[26px]" : "text-[22px]"}`}>
        <div className="flex items-center">
          {game?.state === "in" && <span className="w-[12px] h-[12px] mr-2 rounded-full bg-live" />}
          {status}
        </div>
        {count > MAX_DOTS && (
          <span className="font-normal text-white/75">
            {index + 1} of {count}
          </span>
        )}
        {count > 1 && count <= MAX_DOTS && (
          <div className="flex items-center space-x-2">
            {Array.from({ length: count }, (_, i) => (
              <span key={i} className={`w-[9px] h-[9px] rounded-full ${i === index ? "bg-white" : "bg-white/30"}`} />
            ))}
          </div>
        )}
        {periodPicked ? (
          <span className="-my-1 px-3 py-1 rounded-full bg-white/25 whitespace-nowrap">{period}</span>
        ) : (
          corner ?? <span className="font-normal text-white/75 whitespace-nowrap">{next ? game?.day : period}</span>
        )}
      </div>

      {game ? (
        <div>
          <div className="flex items-start justify-between">
            {side(game.away)}
            {game.state === "pre" ? (
              <div className={`flex flex-col items-center text-center ${wide ? "pt-5" : "pt-4"}`}>
                <span className={`font-bold whitespace-nowrap ${wide ? "text-[52px] leading-[60px]" : "text-[32px] leading-[38px]"}`}>
                  {game.time}
                </span>
                <span className={`text-white/75 whitespace-nowrap ${wide ? "text-[26px]" : "text-[20px]"}`}>
                  {[game.day, game.tv].filter(Boolean).join(" · ")}
                </span>
                {note}
              </div>
            ) : (
              <div className="flex flex-col items-center">
                <Scores game={game} wide={wide} />
                {note}
              </div>
            )}
            {side(game.home)}
          </div>
          {game.situation && (
            <div className={`text-center ${wide ? "text-[22px] leading-[26px]" : "text-[19px] leading-[23px]"}`}>{game.situation}</div>
          )}
          {odds && (
            <div className={`mt-1 text-center whitespace-nowrap ${wide ? "text-[20px] leading-[25px]" : "text-[18px] leading-[23px]"}`}>
              <span className="text-white/75">{game.state === "pre" ? "Line" : "Pre-game line"}</span> {odds}
            </div>
          )}
        </div>
      ) : (
        <OffTeams off={off} wide={wide} />
      )}

      {game && <StatTable game={game} wide={wide} />}
    </div>
  );
};

// ---------- rows ----------

// A game in the narrow home column: "CHI 29  MIA 23  F", or "CHI  BUF -2.5  Sat"
export const ScoreLine: React.FC<{ game: Game }> = ({ game }) => {
  // Before the game the spread stands where the favorite's score will be.
  const [favorite, spread] = (game.state === "pre" && game.odds?.line.split(" ")) || [];
  const before = game.state === "pre";
  // The row is 246px wide. Each team gets 94px, or less if the status is long, such as "F/2OT".
  const width = Math.min(94, Math.floor((246 - textWidth(game.brief, false) * 18) / 2) - 10);
  const side = (s: GameSide) => {
    const number = before ? (s.abbr === favorite && spread) || "" : s.score;
    // The name gives way first, down to 16px, then the number, with 7px between them.
    const numberWidth = textWidth(number, !before);
    const name = Math.max(16, fitSize(s.abbr, width - 7 - numberWidth * (before ? 18 : 22), 22));
    const numberSize = Math.min(before ? 18 : 22, Math.floor((width - 7 - textWidth(s.abbr) * name) / (numberWidth || 1)));
    return (
      <div className={`shrink-0 flex items-baseline mr-[10px] ${hasLost(game, s) ? "text-mute font-normal" : "font-bold"}`} style={{ width }}>
        <span style={{ fontSize: name }}>{s.abbr}</span>
        <span className={`!ml-auto ${before ? "font-normal text-mute" : ""}`} style={{ fontSize: numberSize }}>
          {number}
        </span>
      </div>
    );
  };
  return (
    <div className="flex items-center h-[38px] text-[22px]">
      {side(game.away)}
      {side(game.home)}
      <span className={`!ml-auto text-[18px] whitespace-nowrap ${game.state === "in" ? "text-live" : "text-mute"}`}>{game.brief}</span>
    </div>
  );
};

const RowLogo: React.FC<{ league: LeagueInfo }> = ({ league }) => (
  <span className="mr-[6px]">
    <LeagueLogo league={league} size={26} />
  </span>
);

const offText = (s: Slide) => (s.bye ? "On bye" : "Not playing");

// The same for favorites that aren't playing, e.g. "LV, DEN  On bye".
export const OffLine: React.FC<{ slide: Slide }> = ({ slide }) => (
  <div className="flex items-center h-[38px] text-[22px] space-x-3">
    <span className="font-bold truncate">{slide.off?.map((t) => t.abbr).join(", ")}</span>
    <span className="!ml-auto text-[18px] whitespace-nowrap text-mute">{offText(slide)}</span>
  </div>
);

// The top 25, all on one screen.
export const Poll: React.FC<{ list: LeaderList; teams: Map<string, Team>; favs: Set<string> }> = ({ list, teams, favs }) => (
  <div
    className="flex-1 grid"
    style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gridTemplateRows: `repeat(${Math.ceil(list.rows.length / 2)}, 1fr)`, gridAutoFlow: "column" }}
  >
    {list.rows.map((r, i) => (
      <div
        key={r.abbr}
        className="pl-5 pr-4 flex items-center text-[21px]"
        style={favs.has(r.abbr) ? { background: shadesOf(teams.get(r.abbr)).deep } : undefined}
      >
        <span className="w-[34px] shrink-0 text-mute">{i + 1}</span>
        <TeamLogo team={teams.get(r.abbr)} abbr={r.abbr} size={27} />
        <span className="ml-3 font-bold truncate">{teams.get(r.abbr)?.short ?? r.player}</span>
        <span className="!ml-auto pl-2 text-white/75">{r.value}</span>
      </div>
    ))}
  </div>
);

// One game as a full-width row on the Scores screen. With `league`, its logo is shown too.
// Drawn again only if something in it changed: college basketball has up to 180 games in a day,
// too many to go through for every step of the dial.
export const GameRow = React.memo<{ game: Game; teams: Map<string, Team>; league?: LeagueInfo }>(({ game, teams, league }) => {
  // In college there can be a long name, a ranking and a score of three digits: "20 CONN 112".
  // Both names get the size that fits the longer one: 174px, less 10 between name and score.
  const nameSize = (score: number) => {
    const fits = (s: GameSide) => {
      const rank = s.rank ? textWidth(`${s.rank}`, false) * 0.74 : 0;
      const room = 164 - (s.rank ? 6 : 0) - textWidth(s.score) * score;
      return Math.floor(room / (textWidth(s.abbr) + rank));
    };
    return Math.min(28, fits(game.away), fits(game.home));
  };
  const scoreSize = game.state === "pre" || nameSize(42) > 22 ? 42 : 35;
  const name = game.state === "pre" ? 28 : nameSize(scoreSize);
  const side = (s: GameSide) => (
    <div className="flex items-center w-[262px] shrink-0">
      <TeamLogo team={teams.get(s.abbr)} abbr={s.abbr} size={52} />
      <div className="ml-4">
        <div className="leading-[32px] font-bold whitespace-nowrap" style={{ fontSize: name }}>
          <Abbr side={s} />
        </div>
        <div className="text-[18px] leading-[22px] text-mute">{s.record}</div>
      </div>
      {game.state !== "pre" && (
        <span className={`!ml-auto pr-5 font-bold ${hasLost(game, s) ? "text-mute" : ""}`} style={{ fontSize: scoreSize }}>
          {s.score}
        </span>
      )}
    </div>
  );
  return (
    <div
      className="w-full h-[84px] pl-6 pr-3 flex items-center border-b border-line"
      style={{ background: gameShades(game, teams).deep }}
    >
      {side(game.away)}
      {side(game.home)}
      <div className="!ml-auto text-right text-[18px] leading-[23px] text-mute whitespace-nowrap">
        <div className={`flex items-center justify-end text-[21px] leading-[26px] font-bold ${game.state === "in" ? "text-live" : "text-white"}`}>
          {league && <RowLogo league={league} />}
          {game.state === "pre" ? game.when : game.detail}
        </div>
        {game.note ? (
          <>
            <div style={{ fontSize: Math.min(18, Math.floor(190 / (textWidth(oddsText(game), false) || 1))) }}>{oddsText(game)}</div>
            <div className="max-w-[190px] truncate">{shortNote(game)}</div>
          </>
        ) : (
          <>
            {game.odds && <div>{game.odds.line}</div>}
            {game.odds?.total && <div>O/U {game.odds.total}</div>}
          </>
        )}
      </div>
    </div>
  );
});

// Favorites that aren't playing, as such a row. Their names only fit up to four.
export const OffRow: React.FC<{ slide: Slide; league?: LeagueInfo }> = ({ slide: { off = [], bye }, league }) => (
  <div className="w-full h-[84px] pl-6 pr-3 flex items-center border-b border-line">
    {off.slice(0, 8).map((t) => (
      <div key={t.abbr} className={`flex items-center ${off.length <= 4 ? "w-[140px]" : "mr-4"}`}>
        <TeamLogo team={t} abbr={t.abbr} size={52} />
        {off.length <= 4 && <span className="ml-2 text-[24px] font-bold">{t.abbr}</span>}
      </div>
    ))}
    <div className="!ml-auto flex items-center text-[21px] font-bold text-mute whitespace-nowrap">
      {league && <RowLogo league={league} />}
      {offText({ bye })}
    </div>
  </div>
);
