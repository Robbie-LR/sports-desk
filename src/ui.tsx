// Small building blocks shared by the screens. Sized for the Car Thing's
// 800x480 display: scores >= 36px, labels >= 18px, touch targets >= 88px.
import React, { useState } from "react";
import { DeskThing } from "@deskthing/client";
import { Game, Team } from "../shared/nfl";

// Team logo, loaded through DeskThing's image proxy because the Car Thing
// itself has no internet access. Falls back to a team-colored circle with the
// abbreviation if the logo hasn't loaded (or fails).
export const TeamLogo: React.FC<{ team?: Team; abbr: string; size: number }> = ({ team, abbr, size }) => {
  const [failed, setFailed] = useState(false);
  if (team?.logo && !failed) {
    return (
      <img
        src={DeskThing.useProxy(team.logo)}
        alt={abbr}
        width={size}
        height={size}
        style={{ width: size, height: size, objectFit: "contain" }}
        onError={() => setFailed(true)}
        draggable={false}
      />
    );
  }
  return (
    <div
      className="rounded-full flex items-center justify-center font-bold text-white shrink-0"
      style={{ width: size, height: size, background: `#${team?.color ?? "444444"}`, fontSize: size * 0.32 }}
    >
      {abbr}
    </div>
  );
};

export const stateColor = (g: Game) =>
  g.state === "in" ? "text-emerald-400" : g.state === "post" ? "text-neutral-400" : "text-sky-300";

// Status text: ESPN gives "Final" for finished games and a date/time for upcoming ones.
export const statusText = (g: Game) => g.detail || (g.state === "post" ? "Final" : "");

// One game as a wide row: logo, abbr, score for each side, plus the status.
export const GameRow: React.FC<{
  game: Game;
  teams: Map<string, Team>;
  selected: boolean;
  favorite: boolean;
  onClick?: () => void;
}> = ({ game, teams, selected, favorite, onClick }) => {
  const showScore = game.state !== "pre";
  const side = (s: Game["home"]) => (
    <div className="flex items-center gap-3 min-w-0">
      <TeamLogo team={teams.get(s.abbr)} abbr={s.abbr} size={52} />
      <span className="text-[34px] font-bold w-[88px]">{s.abbr}</span>
      {showScore && <span className="text-[40px] font-bold tabular-nums w-[64px] text-right">{s.score}</span>}
    </div>
  );
  return (
    <button
      onClick={onClick}
      className={`w-full flex items-center gap-6 px-5 h-[92px] rounded-2xl bg-neutral-900 border-4 text-left ${
        selected ? "border-sky-500" : favorite ? "border-emerald-700" : "border-transparent"
      }`}
    >
      {side(game.away)}
      <span className="text-[28px] text-neutral-500">@</span>
      {side(game.home)}
      <span className={`ml-auto text-[22px] font-semibold text-right ${stateColor(game)}`}>{statusText(game)}</span>
    </button>
  );
};

export const Header: React.FC<{ title: string; right?: React.ReactNode }> = ({ title, right }) => (
  <div className="h-[64px] shrink-0 flex items-center justify-between px-6 border-b border-neutral-800">
    <span className="text-[28px] font-bold">{title}</span>
    <div className="text-[20px] text-neutral-400 flex items-center gap-4">{right}</div>
  </div>
);
