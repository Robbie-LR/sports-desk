// Building blocks shared by the screens. Games are rounded cards: on home and the full screen
// the two teams' colors meet on a slant above the stats, in lists both colors blend.
// Sized for the Car Thing's 800x480 display: text is never smaller than 18px.
//
// Two rules for the Car Thing's browser (Chrome 69):
//  - `gap` does nothing on flex boxes, only on grids. Use space-x-*/space-y-*.
//    Those set a margin on each child, so a child that needs ml-auto uses !ml-auto.
//  - Content inside a <button> is sized too narrow, so tappable areas use <Tap>.
import React, { useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import type { Slide } from "../shared/slides";
import type { Game, GameSide, LeaderList, LeagueInfo, SideStat, StatLine, Team, TeamGroup } from "../shared/types";
import { fitSize, textWidth } from "./fit";
import { type TeamShades, barColor, blendBackground, blendShades, matchupPair, splitBackground, teamShades } from "./teamColor";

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

// `bare` is for lists of cards, which need no line under it.
export const Header: React.FC<{ title: string; right?: React.ReactNode; bare?: boolean }> = ({ title, right, bare }) => (
  <div className={`h-[60px] shrink-0 flex items-center justify-between pl-6 ${bare ? "pr-[18px]" : "pr-3 border-b border-line"}`}>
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

// Swiping sideways across the children: onSwipe(1) when the finger moves left (the next one),
// -1 when it moves right. Pointer events, so a finger on the Car Thing and a mouse both work.
// A tap still taps, but the tap that ends a swipe is dropped, so a swipe that starts on
// "Edit teams" doesn't open the team list.
const SWIPE_PX = 40;
export const Swipe: React.FC<{ onSwipe: (dir: 1 | -1) => void; children: React.ReactNode }> = ({ onSwipe, children }) => {
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  return (
    <div
      className="w-full h-full"
      style={{ touchAction: "none" }}
      onPointerDown={(e) => {
        start.current = { x: e.clientX, y: e.clientY };
        swiped.current = false;
      }}
      onPointerUp={(e) => {
        const s = start.current;
        start.current = null;
        if (!s) return;
        const dx = e.clientX - s.x;
        const dy = e.clientY - s.y;
        if (Math.abs(dx) < SWIPE_PX || Math.abs(dx) < 1.5 * Math.abs(dy)) return;
        swiped.current = true;
        onSwipe(dx < 0 ? 1 : -1);
      }}
      onPointerCancel={() => (start.current = null)}
      onClickCapture={(e) => {
        if (!swiped.current) return;
        swiped.current = false;
        e.stopPropagation();
        e.preventDefault();
      }}
    >
      {children}
    </div>
  );
};

// The way the last change went, so the next card comes in from that side: 1 from the right.
export const slideClass = (dir: number) => (dir > 0 ? "slide-next" : dir < 0 ? "slide-back" : "");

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

// "CHI -16.5 · O/U 39.5". In hockey the line already is the favorite's.
const oddsText = (g: Game) => {
  if (!g.odds) return "";
  const { line, total } = g.odds;
  return [line, total && `O/U ${total}`].filter(Boolean).join(" · ");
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

// ---------- the game card ----------

// Who has the ball in football: a small white football by the team's name.
const Ball: React.FC<{ width: number; className?: string; style?: React.CSSProperties }> = ({ width, className = "", style }) => (
  <svg role="img" aria-label="Has the ball" width={width} height={Math.round(width * 0.64)} viewBox="0 0 25 16" className={`shrink-0 ${className}`} style={style}>
    <path d="M1 8 C5.5 0.5 19.5 0.5 24 8 C19.5 15.5 5.5 15.5 1 8 Z" fill="#ffffff" />
    <path d="M8 8 H17 M10 5.8 V10.2 M12.5 5.8 V10.2 M15 5.8 V10.2" fill="none" stroke="#14181f" strokeWidth={1.5} strokeLinecap="round" />
  </svg>
);
const hasBall = (g: Game, s: GameSide) => !!g.possession && g[g.possession] === s;

// A live game's status, quarter first and the clock in green: "2nd 7:49" for ESPN's "7:49 - 2nd".
// Anything else (such as "Halftime" or "End of 3rd") as ESPN writes it.
const LiveStatus: React.FC<{ detail: string }> = ({ detail }) => {
  const m = detail.match(/^(\d{1,2}:\d\d(?:\.\d)?) - (.+)$/);
  if (!m) return <>{detail}</>;
  return (
    <>
      {m[2]}
      <span className="ml-[10px] text-[#7dffa8]">{m[1]}</span>
    </>
  );
};

// Football, during play: the down in a yellow pill (red inside the 20) and the ball's spot.
const DownLine: React.FC<{ down: NonNullable<Game["down"]>; wide?: boolean }> = ({ down, wide }) => (
  <div className={`flex items-center justify-center font-bold whitespace-nowrap ${wide ? "text-[26px] leading-[34px] h-[36px]" : "text-[27px] leading-[34px] h-[38px]"}`}>
    <span
      className="px-[10px] rounded-[8px]"
      style={down.redZone ? { background: "#ff4d4d", color: "#ffffff" } : { background: "#ffd84d", color: "#1b1500" }}
    >
      {down.text}
    </span>
    {down.spot && <span className="ml-[12px]">{down.spot}</span>}
  </div>
);

// Hockey, during a power play: the team on it in a yellow pill (red at 5 on 3), the skaters
// and the time until the short team is back. Even strength short-handed (4 on 4) gets a grey pill.
const PowerPlayLine: React.FC<{ game: Game; wide?: boolean }> = ({ game, wide }) => {
  const pp = game.powerPlay!;
  const two = pp.skaters === "5 on 3";
  return (
    <div className={`flex items-center justify-center font-bold whitespace-nowrap ${wide ? "text-[26px] leading-[34px] h-[36px]" : "text-[27px] leading-[34px] h-[38px]"}`}>
      <span
        className="px-[10px] rounded-[8px]"
        style={!pp.team ? { background: "rgba(255,255,255,0.25)" } : two ? { background: "#ff4d4d", color: "#ffffff" } : { background: "#ffd84d", color: "#1b1500" }}
      >
        {pp.team ? `${game[pp.team].abbr} PP` : pp.skaters}
      </span>
      <span className="ml-[12px]">{pp.team ? `${pp.skaters} · ${pp.left}` : pp.left}</span>
    </div>
  );
};

// Basketball, live: each team's timeouts left as dots, its fouls in this period, and a yellow
// "Bonus" (white "2x bonus" in college) when the other team's fouls give it free throws. The
// small card has the teams side by side, the full screen one under the other.
const HoopsLine: React.FC<{ game: Game; wide?: boolean }> = ({ game, wide }) => {
  const line = game.hoops!;
  const part = (s: "away" | "home", mirror: boolean) => {
    const h = line[s];
    const dots = (
      <span key="dots" className="flex items-center">
        {Array.from({ length: Math.max(h.timeouts, 0) }, (_, i) => (
          <span key={i} className={`rounded-full bg-white ${wide ? "w-[9px] h-[9px] mr-[4px]" : "w-[9px] h-[9px] mx-[2px]"}`} />
        ))}
        {h.timeouts === 0 && <span className="text-white/60 text-[18px]">no TO</span>}
      </span>
    );
    const fouls = <span key="fouls" className="mx-[8px] text-white/90">{h.fouls} {h.fouls === 1 ? "foul" : "fouls"}</span>;
    const bonus = h.bonus && (
      <span
        key="bonus"
        className="px-[7px] rounded-[6px] text-[17px] leading-[24px] font-bold"
        style={h.bonus === "double" ? { background: "#ffffff", color: "#14181f" } : { background: "#ffd84d", color: "#1b1500" }}
      >
        {h.bonus === "double" ? "2x BONUS" : "BONUS"}
      </span>
    );
    const parts = wide ? [<span key="abbr" className="w-[64px] font-bold text-left">{game[s].abbr}</span>, dots, fouls, bonus] : [dots, fouls, bonus];
    return <div className={`flex items-center ${mirror ? "flex-row-reverse" : ""}`}>{parts}</div>;
  };
  return wide ? (
    <div className="text-[21px] leading-[26px] whitespace-nowrap">
      {part("away", false)}
      {part("home", false)}
    </div>
  ) : (
    <div className="flex items-center justify-between text-[20px] leading-[30px] h-[34px] whitespace-nowrap">
      {part("away", false)}
      {part("home", true)}
    </div>
  );
};

// Baseball, during an at-bat: the bases (yellow with a runner on), the count, the outs as
// dots, and who is batting. The full screen has a second line with the pitcher.
const DiamondLine: React.FC<{ game: Game; wide?: boolean }> = ({ game, wide }) => {
  const d = game.diamond!;
  const base = (x: number, y: number, on: boolean) => (
    <rect x={x - 8} y={y - 8} width={16} height={16} transform={`rotate(45 ${x} ${y})`} rx={2} fill={on ? "#ffd84d" : "none"} stroke={on ? "#ffd84d" : "rgba(255,255,255,0.7)"} strokeWidth={2.5} />
  );
  const bases = (
    <svg width={60} height={40} viewBox="0 0 60 40" className="shrink-0">
      {base(30, 13, d.bases[1])}
      {base(47, 27, d.bases[0])}
      {base(13, 27, d.bases[2])}
    </svg>
  );
  const outs = (
    <span className="flex items-center ml-[12px]">
      {[0, 1, 2].map((i) => (
        <span key={i} className={`w-[11px] h-[11px] mx-[2px] rounded-full ${i < d.outs ? "bg-white" : "border-2 border-white/50"}`} />
      ))}
      <span className="ml-[5px] text-white/80 font-normal">{d.outs === 1 ? "out" : "outs"}</span>
    </span>
  );
  const count = <span className="ml-[10px]">{d.balls}-{d.strikes}</span>;
  return (
    <div className={`flex flex-col items-center whitespace-nowrap ${wide ? "text-[24px] leading-[30px]" : "text-[24px] leading-[34px]"}`}>
      <div className="flex items-center justify-center font-bold">
        {bases}
        {count}
        {outs}
        {!wide && d.batter && <span className="ml-[14px] font-normal text-[20px] text-white/90 truncate max-w-[150px]">{d.batter}</span>}
      </div>
      {wide && (d.batter || d.pitcher) && (
        <div className="text-[19px] leading-[23px] text-white/90">
          {[d.batter && `${d.batter} batting`, d.pitcher && `${d.pitcher} pitching`].filter(Boolean).join(" · ")}
        </div>
      )}
    </div>
  );
};

const total = (s: SideStat) => s.total || "-";

// A team's number as one value for the bars: "4/9" is a rate, "+9" and "51.7%" are numbers.
const valueOf = (text: string) => {
  const t = text.replace(/[,%+]/g, "");
  const part = t.match(/^(-?[\d.]+)\/([\d.]+)$/);
  if (part) return Number(part[2]) > 0 ? Number(part[1]) / Number(part[2]) : 0;
  return /^-?[\d.]+$/.test(t) ? Number(t) : NaN;
};

// How long each team's bar is, from 0 to 1: the better number gets the full one. None where
// neither more nor less is better (hockey's saves and hits), or without two numbers.
export const barLengths = (s: StatLine): [number, number] | undefined => {
  const [a, h] = [valueOf(s.away.total), valueOf(s.home.total)];
  if (!s.better || !isFinite(a) || !isFinite(h)) return undefined;
  if (s.better === "lower") {
    if (a < 0 || h < 0) return undefined;
    const low = Math.min(a, h);
    return [a ? low / a : 1, h ? low / h : 1];
  }
  const floor = Math.min(0, a, h); // a turnover margin can be below zero
  const top = Math.max(a, h) - floor;
  return top > 0 ? [(a - floor) / top, (h - floor) / top] : [0, 0];
};

// One category: both teams' numbers with its name between, a bar under them shared out by who
// is ahead, and each team's top player. `width` is the room inside the card.
const StatBlock: React.FC<{ s: StatLine; colors: [string, string]; width: number; wide?: boolean; tight?: boolean }> = ({ s, colors, width, wide, tight }) => {
  const lengths = barLengths(s);
  const share = lengths && (lengths[0] + lengths[1] ? lengths[0] / (lengths[0] + lengths[1]) : 0.5);
  const room = width - 4; // 4px between the two parts
  const left = share === undefined ? 0 : Math.round(room * share);
  const number = `w-[90px] font-bold ${wide ? "text-[28px]" : "text-[23px]"}`;
  const player = (x: SideStat) => (
    <div className="flex min-w-0 space-x-2">
      <span className="font-bold truncate">{x.player}</span>
      <span className={`shrink-0 ${wide ? "text-pale" : "text-soft"}`}>{wide ? x.long : x.text}</span>
    </div>
  );
  return (
    <div>
      <div className={`flex items-center justify-between ${wide ? "leading-[28px]" : "leading-[26px]"}`}>
        <span className={number}>{total(s.away)}</span>
        <span className={`whitespace-nowrap ${wide ? "text-[20px] text-pale" : "text-[18px] text-soft"}`}>{s.label}</span>
        <span className={`${number} text-right`}>{total(s.home)}</span>
      </div>
      <div className={`flex h-[6px] ${tight ? "my-[1px]" : "my-[2px]"}`}>
        {share !== undefined && left > 0 && <span className="h-full rounded-[3px]" style={{ width: left, background: colors[0] }} />}
        {share !== undefined && room - left > 0 && <span className="!ml-auto h-full rounded-[3px]" style={{ width: room - left, background: colors[1] }} />}
      </div>
      <div className={`flex justify-between space-x-3 whitespace-nowrap ${wide ? "h-[24px] text-[20px] leading-[24px]" : "h-[23px] text-[18px] leading-[23px]"}`}>
        {player(s.away)}
        {player(s.home)}
      </div>
    </div>
  );
};

// On the full screen only: a team number without a player, such as turnovers, with a bar on
// each side of its name. A long name gets more room from the bars.
const ROW_WIDTH = 658;
const TeamRow: React.FC<{ s: StatLine; colors: [string, string] }> = ({ s, colors }) => {
  const lengths = barLengths(s);
  const labelWidth = Math.max(190, Math.ceil(textWidth(s.label, false) * 20) + 10);
  const bar = Math.floor((ROW_WIDTH - 168 - labelWidth) / 2);
  const track = (i: 0 | 1) => (
    <div className={`h-[8px] rounded-[4px] flex ${lengths ? "bg-[#303743]" : ""} ${i ? "justify-start" : "justify-end"}`} style={{ width: bar }}>
      {lengths && lengths[i] > 0 && <div className="h-full rounded-[4px]" style={{ width: Math.max(8, Math.round(bar * lengths[i])), background: colors[i] }} />}
    </div>
  );
  return (
    <div className="h-[28px] flex items-center justify-between leading-[28px] text-[25px] font-bold">
      <span className="w-[84px] whitespace-nowrap">{total(s.away)}</span>
      {track(0)}
      <span className="text-center text-[20px] font-normal text-[#c3c8d0] whitespace-nowrap" style={{ width: labelWidth }}>
        {s.label}
      </span>
      {track(1)}
      <span className="w-[84px] text-right whitespace-nowrap">{total(s.home)}</span>
    </div>
  );
};

// NFL, live: each team's chance of winning at its end of one shared bar. A team that just gained 10 points or more gets a green arrow and the points.
// The arrow is drawn with borders: the Car Thing's fonts may not have one.
// While the game is on nothing is certain: 99.5% shows as ">99%", not "100%".
export const chanceText = (n: number) => (n > 99 && n < 100 ? ">99%" : n > 0 && n < 1 ? "<1%" : `${Math.round(n)}%`);

const WinRow: React.FC<{ win: NonNullable<Game["win"]>; colors: [string, string]; wide?: boolean }> = ({ win, colors, wide }) => {
  const width = wide ? ROW_WIDTH : 425;
  const number = wide ? 110 : 92;
  const bar = width - 2 * number - 16; // 8px on each side of it
  const side = (i: 0 | 1) => {
    const key = i ? "home" : "away";
    const swing = win.swing === key && !!win.by && (
      <span className={`inline-flex items-center text-[#7dffa8] ${wide ? "text-[20px]" : "text-[18px]"} ${i ? "mr-[6px]" : "ml-[6px]"}`}>
        <span className="mr-[2px]" style={{ width: 0, height: 0, borderLeft: "6px solid transparent", borderRight: "6px solid transparent", borderBottom: "10px solid #7dffa8" }} />
        {win.by}
      </span>
    );
    return (
      <span className={`flex items-center whitespace-nowrap ${i ? "justify-end" : ""}`} style={{ width: number }}>
        {i ? swing : null}
        {chanceText(win[key])}
        {i ? null : swing}
      </span>
    );
  };
  // One bar: the away team's color from the left, the home team's from the right, meeting where
  // the chances split. The words sit on it, white with a shadow to read on any team color.
  const split = Math.round((bar * win.away) / Math.max(1, win.away + win.home));
  const height = wide ? 26 : 22;
  return (
    <div className={`flex items-center justify-between font-bold ${wide ? "h-[28px] leading-[28px] text-[25px]" : "h-[22px] leading-[22px] text-[20px]"}`}>
      {side(0)}
      <div className="relative flex rounded-[6px] overflow-hidden" style={{ width: bar, height }}>
        <div style={{ width: split, background: colors[0] }} />
        <div style={{ width: bar - split, background: colors[1] }} />
        <span
          className={`absolute top-0 left-0 w-full text-center whitespace-nowrap text-white ${wide ? "text-[20px]" : "text-[18px]"}`}
          style={{ lineHeight: `${height}px`, textShadow: "0 0 3px rgba(0,0,0,0.9), 0 1px 2px rgba(0,0,0,0.9)" }}
        >
          Win chance
        </span>
      </div>
      {side(1)}
    </div>
  );
};

// The dark part of the card. Home has the three categories with players; the full screen also
// the team numbers. A live NFL game has its win chances on top.
const StatList: React.FC<{ game: Game; pair: [TeamShades, TeamShades]; wide?: boolean }> = ({ game, pair, wide }) => {
  const colors: [string, string] = [barColor(pair[0]), barColor(pair[1])];
  // On the full screen, a league without team-only rows (football) spreads its categories out.
  const rows = game.stats.some((s) => s.extra);
  const win = game.state === "in" ? game.win : undefined;
  return (
    <div className={wide ? (rows ? "space-y-[2px]" : win ? "space-y-[10px]" : "space-y-[16px]") : win ? "space-y-[3px]" : "space-y-[5px]"}>
      {win && <WinRow win={win} colors={colors} wide={wide} />}
      {game.stats
        .filter((s) => !s.extra)
        .map((s) => (
          <StatBlock key={s.label} s={s} colors={colors} width={wide ? 700 : 425} wide={wide} tight={!wide && !!win} />
        ))}
      {wide && game.stats.filter((s) => s.extra).map((s) => <TeamRow key={s.label} s={s} colors={colors} />)}
    </div>
  );
};

const shadesOf = (t?: Team) => teamShades(t?.color, t?.alt);

// The colors behind a game: both teams', blended. Similar ones are told apart by matchupPair.
export const gameShades = (game: Game, teams: Map<string, Team>) =>
  blendShades(matchupPair(teams.get(game.away.abbr), teams.get(game.home.abbr)));

const MAX_DOTS = 8; // with more teams than this, say "3 of 17" instead

// The teams that aren't playing, sized to fill the card: usually 2 to 6 on bye.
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

// Both scores, as big as fits between the teams: three digits each, as in basketball, need
// smaller ones.
const Scores: React.FC<{ game: Game; wide?: boolean }> = ({ game, wide }) => {
  const room = wide ? 380 - 82 : 241 - 46; // less the dash between them
  const size = Math.min(wide ? 92 : 76, Math.floor(room / (textWidth(game.away.score + game.home.score) || 1)));
  const score = (s: GameSide) => <span className={hasLost(game, s) ? "opacity-60" : ""}>{s.score}</span>;
  return (
    <div className="flex items-center font-bold" style={{ fontSize: size, lineHeight: wide ? "92px" : "84px", letterSpacing: wide ? -4 : -3 }}>
      {score(game.away)}
      <span className={`rounded bg-white/40 ${wide ? "w-[34px] h-[7px] mx-6" : "w-[22px] h-[5px] mx-3"}`} />
      {score(game.home)}
    </div>
  );
};

// One game as a card: the teams on their colors at the top, the stats on dark below. Or the
// teams that aren't playing. `wide` is the full-screen version, `focused` draws the dial's frame.
export const TeamPanel: React.FC<{
  slide: Slide;
  teams: Map<string, Team>;
  period: string; // e.g. "Week 14"
  periodPicked: boolean; // true if that isn't the current one
  count: number;
  index: number;
  wide?: boolean;
  focused?: boolean;
  blend?: boolean; // the teams' colors blend into each other instead of meeting on a line
  corner?: React.ReactNode; // replaces the period in the top right, unless another one is picked
  places?: Record<string, string>; // each team's place in its division, e.g. "2nd", shown after its record
}> = ({ slide: { game, next, off = [], bye }, teams, period, periodPicked, count, index, wide, focused, blend, corner, places }) => {
  const pair = game && matchupPair(teams.get(game.away.abbr), teams.get(game.home.abbr));
  const pre = game?.state === "pre";
  const status = game ? (next ? "Next game" : pre ? "Upcoming" : game.detail) : bye ? "On bye" : "Not playing";

  const live = game?.state === "in" && !next;
  const header = (
    <div className={`shrink-0 flex items-center justify-between font-bold ${wide ? "text-[26px] leading-[32px]" : "text-[22px] leading-[28px]"}`}>
      {/* A live game's quarter and clock are bigger than the rest of the line, to read from afar. */}
      <div className={`flex items-center whitespace-nowrap ${live ? (wide ? "text-[31px]" : "text-[28px]") : ""}`}>
        {game?.state === "in" && <span className="w-[12px] h-[12px] mr-2 rounded-full bg-live" />}
        {live ? <LiveStatus detail={status} /> : status}
      </div>
      {count > 1 && (wide || count > MAX_DOTS) && (
        <span className={`font-normal ${wide ? "text-[22px]" : ""}`}>
          {index + 1} of {count}
        </span>
      )}
      {count > 1 && !wide && count <= MAX_DOTS && (
        <div className="flex items-center space-x-2">
          {Array.from({ length: count }, (_, i) => (
            <span key={i} className={`w-[9px] h-[9px] rounded-full ${i === index ? "bg-white" : "bg-white/30"}`} />
          ))}
        </div>
      )}
      {periodPicked ? (
        <span className="-my-1 px-3 py-1 rounded-full bg-white/25 whitespace-nowrap">{period}</span>
      ) : (
        corner ?? <span className="font-normal text-white/90 whitespace-nowrap">{next ? game?.day : period}</span>
      )}
    </div>
  );

  // The team with the ball has its logo ringed in white and its name on a white tab; the other
  // team fades back a little. Only during play, so not at halftime or between quarters.
  const side = (s: GameSide) => {
    const has = !!game && hasBall(game, s);
    const waits = !!game?.possession && !has;
    const logo = wide ? 92 : 80;
    return (
      <div className={`shrink-0 flex flex-col items-center ${wide ? "w-[160px]" : "w-[92px]"}`} style={waits ? { opacity: 0.75 } : undefined}>
        <div className="rounded-full" style={has ? { boxShadow: "0 0 0 4px #ffffff" } : undefined}>
          <TeamLogo team={teams.get(s.abbr)} abbr={s.abbr} size={logo} />
        </div>
        <span
          className={`relative mt-1 font-bold whitespace-nowrap ${wide ? "text-[28px] leading-[32px]" : "text-[25px] leading-[29px]"} ${has ? "px-[8px] rounded-[7px]" : ""}`}
          style={has ? { background: "#ffffff", color: "#14181f" } : undefined}
        >
          <Abbr side={s} />
        </span>
      <span className={`text-white/90 whitespace-nowrap ${wide ? "text-[20px] leading-[23px]" : "text-[18px] leading-[21px]"}`}>
        {[s.record, places?.[s.abbr]].filter(Boolean).join(" · ")}
      </span>
      </div>
    );
  };

  let match: React.ReactNode = null;
  if (game) {
    const odds = oddsText(game);
    const line = odds && (
      <div key="line" className={`whitespace-nowrap ${wide ? "text-[18px] leading-[24px]" : "mt-1 text-center text-[18px] leading-[23px]"}`}>
        <span className="text-white/75">{pre ? "Line" : "Pre-game line"}</span> {odds}
      </div>
    );
    const note = !!game.note && (
      <div key="note" className={`truncate text-center ${wide ? "max-w-[370px] text-[20px] leading-[25px]" : "max-w-[240px] text-[18px] leading-[23px] text-white/90"}`}>
        {game.note}
      </div>
    );
    const time = pre && (
      <>
        <span className={`font-bold whitespace-nowrap ${wide ? "text-[52px] leading-[58px]" : "text-[32px] leading-[38px]"}`}>{game.time}</span>
        <span className={`whitespace-nowrap ${wide ? "text-[22px] leading-[28px]" : "text-[20px] leading-[25px]"}`}>{[game.day, game.tv].filter(Boolean).join(" · ")}</span>
      </>
    );
    if (wide) {
      // Under the score there is room for two lines: what is happening, the note, the line.
      const situation = game.down ? (
        <DownLine key="situation" down={game.down} wide />
      ) : game.powerPlay ? (
        <PowerPlayLine key="situation" game={game} wide />
      ) : game.hoops ? (
        <HoopsLine key="situation" game={game} wide />
      ) : game.diamond ? (
        <DiamondLine key="situation" game={game} wide />
      ) : (
        game.situation && (
          <div key="situation" className="text-[20px] leading-[25px] whitespace-nowrap">
            {game.situation}
          </div>
        )
      );
      match = (
        <div className="flex items-start justify-between">
          {side(game.away)}
          <div className="flex-1 min-w-0 flex flex-col items-center text-center">
            {time || <Scores game={game} wide />}
            {((game.hoops || game.diamond) && !game.down && !game.powerPlay ? [situation] : [situation, note, line]).filter(Boolean).slice(0, 2)}
          </div>
          {side(game.home)}
        </div>
      );
    } else {
      match = (
        <div>
          <div className="flex items-start justify-between">
            {side(game.away)}
            <div className={`flex-1 min-w-0 flex flex-col items-center text-center ${pre ? "pt-4" : ""}`}>
              {time || <Scores game={game} />}
              {note}
            </div>
            {side(game.home)}
          </div>
          {game.down ? (
            <DownLine down={game.down} />
          ) : game.powerPlay ? (
            <PowerPlayLine game={game} />
          ) : game.hoops ? (
            <HoopsLine game={game} />
          ) : game.diamond ? (
            <DiamondLine game={game} />
          ) : (
            game.situation && <div className="text-center text-[19px] leading-[23px]">{game.situation}</div>
          )}
          {/* During a game the pre-game line gives way here; the full screen still has it. */}
          {game.state !== "in" && line}
        </div>
      );
    }
  }

  const sides = wide ? "pl-[26px] pr-[54px]" : "px-[18px]";
  // The top with the teams; the soft blend covers the whole card and fades out below it.
  const band = wide ? 206 : 250;
  const soft = !!(blend && game && pair);
  return (
    <div className={`fade-in w-full h-full ${wide ? "p-[10px]" : "pl-[10px] pr-[5px] py-[10px]"}`}>
      <div
        className="relative w-full h-full rounded-[24px] overflow-hidden bg-card flex flex-col"
        style={soft ? { background: blendBackground(pair!, band) } : undefined}
      >
        {game && pair ? (
          <>
            <div
              className={`shrink-0 flex flex-col justify-between ${sides} ${wide ? "pt-3 pb-2" : "pt-4 pb-[10px]"}`}
              style={{ height: band, background: soft ? undefined : splitBackground(pair) }}
            >
              {header}
              {match}
            </div>
            <div className={`flex-1 min-h-0 flex flex-col justify-center ${sides}`}>
              <StatList game={game} pair={pair} wide={wide} />
            </div>
          </>
        ) : (
          <div className={`flex-1 flex flex-col ${sides} ${wide ? "pt-3 pb-5" : "pt-4 pb-4"}`}>
            {header}
            <OffTeams off={off} wide={wide} />
          </div>
        )}
        {focused && <div className="dial-focus absolute inset-0 rounded-[24px] pointer-events-none" />}
      </div>
    </div>
  );
};
// ---------- rows ----------

// A game in the narrow home list: "| CHI 29  | MIA 23  F", or "| CHI  | BUF -2.5  Sat", with a
// stripe of each team's color, and a football by the team that has it.
export const ScoreLine: React.FC<{ game: Game; teams: Map<string, Team> }> = ({ game, teams }) => {
  // Before the game the spread stands where the favorite's score will be.
  const [favorite, spread] = (game.state === "pre" && game.odds?.line.split(" ")) || [];
  const before = game.state === "pre";
  // The row is 246px wide, with 10px after each team. Each gets 94px, or less if the status is
  // long, such as "F/2OT". The team with the ball gets 19px more for it.
  const ball = !!game.possession;
  const width = Math.min(94, Math.floor((246 - textWidth(game.brief, false) * 18 - 20 - (ball ? 19 : 0)) / 2));
  const side = (s: GameSide) => {
    const number = before ? (s.abbr === favorite && spread) || "" : s.score;
    const has = hasBall(game, s);
    const room = width - 8; // the stripe and the space after it
    // The name gives way first, down to 16px, then the number, with 7px between them.
    const numberWidth = textWidth(number, !before);
    const name = Math.max(16, fitSize(s.abbr, room - 7 - numberWidth * (before ? 18 : 22), 22));
    const numberSize = Math.min(before ? 18 : 22, Math.floor((room - 7 - textWidth(s.abbr) * name) / (numberWidth || 1)));
    const team = teams.get(s.abbr);
    return (
      <div
        className={`shrink-0 flex items-center mr-[10px] ${hasLost(game, s) ? "text-mute font-normal" : "font-bold"}`}
        style={{ width: width + (has ? 19 : 0) }}
      >
        <span className="shrink-0 w-[4px] h-[22px] mr-[4px] rounded-[2px]" style={{ background: barColor(teamShades(team?.color, team?.alt)) }} />
        <span style={{ fontSize: name }}>{s.abbr}</span>
        {has && <Ball width={15} className="ml-[4px]" />}
        <span className={`!ml-auto ${before ? "font-normal text-mute" : ""}`} style={{ fontSize: numberSize }}>
          {number}
        </span>
      </div>
    );
  };
  return (
    <div className="flex items-center h-[37px] text-[22px]">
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

// One game as a card on the Scores screen, both teams' colors blended. With `league`, its logo
// is shown too. Drawn again only if something in it changed: college basketball has up to 180
// games in a day, too many to go through for every step of the dial.
export const GameRow = React.memo<{ game: Game; teams: Map<string, Team>; league?: LeagueInfo; selected?: boolean }>(({ game, teams, league, selected }) => {
  // In college there can be a long name, a ranking and a score of three digits: "20 CONN 112".
  // Both names get the size that fits the longer one: 153px, less 10 between name and score
  // and 34 for the football.
  const nameSize = (score: number) => {
    const fits = (s: GameSide) => {
      const rank = s.rank ? textWidth(`${s.rank}`, false) * 0.74 : 0;
      const room = 153 - (s.rank ? 6 : 0) - (hasBall(game, s) ? 34 : 0) - textWidth(s.score) * score;
      return Math.floor(room / (textWidth(s.abbr) + rank));
    };
    return Math.min(28, fits(game.away), fits(game.home));
  };
  const scoreSize = game.state === "pre" || nameSize(42) > 22 ? 42 : 35;
  const name = game.state === "pre" ? 28 : nameSize(scoreSize);
  const side = (s: GameSide) => (
    <div className="flex items-center w-[255px] shrink-0">
      <TeamLogo team={teams.get(s.abbr)} abbr={s.abbr} size={52} />
      <div className="ml-4">
        <div className="flex items-center leading-[32px] font-bold whitespace-nowrap" style={{ fontSize: name }}>
          <span>
            <Abbr side={s} />
          </span>
          {hasBall(game, s) && <Ball width={25} className="ml-[9px]" />}
        </div>
        <div className="text-[18px] leading-[22px] text-pale">{s.record}</div>
      </div>
      {game.state !== "pre" && (
        <span className={`!ml-auto pr-6 font-bold ${hasLost(game, s) ? "text-[#c3c8d0]" : ""}`} style={{ fontSize: scoreSize }}>
          {s.score}
        </span>
      )}
    </div>
  );
  return (
    <div className={`${CARD_ROW} pl-[14px] pr-4 ${selected ? "dial-focus" : ""}`} style={{ background: gameShades(game, teams).deep }}>
      {side(game.away)}
      {side(game.home)}
      <div className="!ml-auto text-right text-[18px] leading-[23px] text-pale whitespace-nowrap">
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

// Favorites that aren't playing, as such a card. Their names only fit up to four.
export const OffRow: React.FC<{ slide: Slide; league?: LeagueInfo; selected?: boolean }> = ({ slide: { off = [], bye }, league, selected }) => (
  <div className={`${CARD_ROW} pl-[14px] pr-4 bg-card ${selected ? "dial-focus" : ""}`}>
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

// 76px high and 8px apart, the same 84px a row had before.
const CARD_ROW = "h-[76px] mr-[6px] mb-[8px] ml-[10px] rounded-[18px] flex items-center";