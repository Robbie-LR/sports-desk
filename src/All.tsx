// "All my teams": the favorites of every league on one screen.
// Screens: home (one game as a panel, beside the list of all of them), myteam (the same game on
// the full screen), list (a row for every game), leagues, teams (whose teams to choose).
// Controls: on home and myteam the dial goes through the games, and on myteam a sideways
// swipe does too. Top buttons 1 and 2 open
// myteam and list, hold 1 = teams, hold 4 = leagues. The rest belongs to one league, so it opens
// that screen in the league of the game being looked at, and leaving it comes back here.
import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AllState, MyGame, Team } from "../shared/types";
import type { Screen as LeagueScreen } from "./Desk";
import { GameRow, Header, LeagueLogo, LeagueTiles, OffLine, OffRow, ScoreLine, Shell, Swipe, TEAM_ROTATE_MS, Tap, TeamPanel, clamp, slideClass, wrap } from "./ui";
import { type HwAction, useHardware } from "./useHardware";

type Screen = "home" | "myteam" | "list" | "leagues" | "teams";
// What the top buttons open in the league of the game being looked at.
const PRESS: Record<number, LeagueScreen> = { 3: "leaders", 4: "random" };
const HOLD: Record<number, LeagueScreen> = { 2: "periods", 3: "odds" };

// The game last in the panel, to come back to after a visit to its league.
let lastShown = "";

const keyOf = (m: MyGame) => `${m.league} ${m.game?.id ?? "off"}`;

const All: React.FC<{
  all: AllState;
  onLeague: (league: string) => void; // open a league
  onVisit: (league: string, screen: LeagueScreen, teams?: string[]) => void; // open one of its screens, then come back
}> = ({ all, onLeague, onVisit }) => {
  const { mine, leagues } = all;
  const [screen, setScreen] = useState<Screen>("home");
  const [shown, setShown] = useState(lastShown); // the game in the panel. By key, as new scores can change the order
  const [listIdx, setListIdx] = useState(0);
  const [fromList, setFromList] = useState(false); // where the full screen was opened

  const info = useMemo(() => new Map(leagues.map((l) => [l.key, l])), [leagues]);
  const real = useMemo(() => leagues.filter((l) => l.key !== all.league.key), [leagues, all.league.key]);
  const teams = useMemo(
    () => new Map(Object.entries(all.teams).map(([league, list]) => [league, new Map(list.map((t) => [t.abbr, t] as [string, Team]))])),
    [all.teams],
  );
  const teamsOf = (league: string) => teams.get(league) ?? new Map<string, Team>();

  // Beside the panel the games stand by league, the league with the first game on top. The
  // panel goes through them in that order.
  const byLeague = useMemo(() => {
    const keys = mine.map((m) => m.league).filter((l, i, list) => list.indexOf(l) === i);
    return keys.map((league) => ({ league, games: mine.filter((m) => m.league === league) }));
  }, [mine]);
  const inPanel = useMemo(() => byLeague.flatMap((b) => b.games), [byLeague]);
  const index = Math.max(0, inPanel.findIndex((m) => keyOf(m) === shown));
  const now: MyGame | undefined = inPanel[index];
  const show = (i: number) => inPanel.length && setShown(keyOf(inPanel[wrap(i, inPanel.length)]));
  // On the full screen the dial and a swipe both move to the next or previous game, and the
  // card comes in from that side. 0 until the first move, so opening it only fades in.
  const [slideDir, setSlideDir] = useState(0);
  const step = (dir: number) => {
    setSlideDir(dir);
    show(index + dir);
  };

  useEffect(() => {
    lastShown = shown;
  }, [shown]);

  // Home moves to the next game every 30 seconds. Opening another screen pauses it.
  const next = inPanel.length > 1 ? keyOf(inPanel[wrap(index + 1, inPanel.length)]) : "";
  useEffect(() => {
    if (screen !== "home" || !next) return;
    const t = setTimeout(() => setShown(next), TEAM_ROTATE_MS);
    return () => clearTimeout(t);
  }, [screen, shown, next]);

  const open = (s: Screen) => {
    setListIdx(s === "leagues" ? wrap(leagues.findIndex((l) => l.key === all.league.key) + 1, leagues.length) : 0);
    setFromList(false);
    setSlideDir(0);
    setScreen(s);
  };
  const openGame = (i: number) => {
    if (!mine[i]) return;
    setShown(keyOf(mine[i]));
    setListIdx(i);
    setFromList(true);
    setSlideDir(0);
    setScreen("myteam");
  };
  const pickLeague = (key: string) => (key === all.league.key ? setScreen("home") : onLeague(key));

  const onAction = (a: HwAction) => {
    // The button above the dial: the standings of the game in view, if its league has them,
    // or else of the first league that does (the NFL, NBA and NHL do).
    if (a.kind === "m") {
      const game = screen === "list" ? mine[clamp(listIdx, mine.length)] : now;
      const league = game && all.standingsIn.includes(game.league) ? game.league : all.standingsIn[0];
      const teams = game?.league === league && game.game ? [game.game.away.abbr, game.game.home.abbr] : undefined;
      return league && onVisit(league, "standings", teams);
    }
    if (a.kind === "preset") {
      const there = (a.long ? HOLD : PRESS)[a.n];
      const league = (screen === "list" ? mine[clamp(listIdx, mine.length)] : now)?.league;
      if (there) return league ? onVisit(league, there) : open("teams");
      return open(a.n === 1 ? (a.long ? "teams" : "myteam") : a.n === 2 ? "list" : "leagues");
    }
    if (a.kind === "back") return setScreen(screen === "myteam" && fromList ? "list" : "home");
    const move = a.kind === "move" ? a : undefined;
    switch (screen) {
      case "home":
        if (move) show(index + move.dir);
        else open(now ? "myteam" : "teams");
        break;
      case "myteam":
        if (move) step(move.dir);
        else open("teams");
        break;
      case "list":
        if (move) setListIdx((i) => clamp(i + move.step, mine.length));
        else openGame(listIdx);
        break;
      case "leagues":
        if (move) setListIdx((i) => wrap(i + move.dir, leagues.length));
        else pickLeague(leagues[listIdx].key);
        break;
      case "teams":
        if (move) setListIdx((i) => wrap(i + move.dir, real.length));
        else onVisit(real[listIdx].key, "picker");
        break;
    }
  };
  useHardware(onAction, screen !== "home", all.scroll, all.standingsIn.some((l) => all.picked[l]));

  // Keep the game in the panel, or the row under the dial, in view.
  const list = useRef<HTMLDivElement | null>(null);
  const selected = useRef<HTMLDivElement | null>(null);
  const first = screen === "home" ? index === 0 : listIdx === 0;
  useEffect(() => {
    if (first) list.current?.scrollTo({ top: 0, behavior: "smooth" }); // with the heading above it
    else selected.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [index, listIdx, first, screen]);

  // ---------- rendering ----------
  const status = all.error ? <span className="text-amber-400">Retrying</span> : <span>{all.updatedText}</span>;

  if (screen === "leagues") {
    return <LeagueTiles title="Pick a league" right={`Now showing ${all.league.name}`} leagues={leagues} selected={listIdx} current={all.league.key} onPick={pickLeague} />;
  }

  if (screen === "teams") {
    const picked = (league: string) => (all.picked[league] ? `${all.picked[league]} picked` : "No teams yet");
    return <LeagueTiles title="Choose teams for" leagues={real} selected={listIdx} note={picked} onPick={(league) => onVisit(league, "picker")} />;
  }

  if (!now) {
    return (
      <Shell bleed>
        <Tap onClick={() => open("teams")} className="m-auto text-[30px]">
          {all.error ?? "Press to pick your teams"}
        </Tap>
      </Shell>
    );
  }

  const league = info.get(now.league);
  const panel = (wide: boolean) => (
    <TeamPanel
      key={keyOf(now)}
      slide={now}
      teams={teamsOf(now.league)}
      period=""
      periodPicked={false}
      count={inPanel.length}
      index={index}
      wide={wide}
      focused={!wide}
      blend={all.cardColors === "blend"}
      places={all.places[now.league]}
      corner={
        <span className="flex items-center font-normal text-white/90 whitespace-nowrap">
          {league && <LeagueLogo league={league} size={wide ? 32 : 28} />}
          <span className="ml-2">{league?.short}</span>
        </span>
      }
    />
  );

  if (screen === "myteam") {
    return (
      <Shell bleed>
        <Swipe onSwipe={step}>
          <div key={keyOf(now)} className={`w-full h-full ${slideClass(slideDir)}`}>
            {panel(true)}
          </div>
        </Swipe>
      </Shell>
    );
  }

  if (screen === "list") {
    return (
      <Shell>
        <Header title={all.league.name} right={status} bare />
        <div ref={list} className="flex-1 overflow-y-auto">
          {mine.map((m, i) => {
            const map = teamsOf(m.league);
            const logo = info.get(m.league);
            return (
              <div key={keyOf(m)} ref={i === listIdx ? selected : undefined} onClick={() => openGame(i)}>
                {m.game ? <GameRow game={m.game} teams={map} league={logo} selected={i === listIdx} /> : <OffRow slide={m} league={logo} selected={i === listIdx} />}
              </div>
            );
          })}
        </div>
      </Shell>
    );
  }

  return (
    <Shell bleed>
      <div className="flex-1 flex">
        <Tap onClick={() => open("myteam")} className="w-[476px] shrink-0 h-screen">
          {panel(false)}
        </Tap>
        <div className="flex-1 min-w-0 mt-[10px] mr-[48px] mb-[10px] ml-[8px] rounded-[20px] bg-card overflow-hidden flex flex-col">
          <div className="shrink-0 pl-3 pr-[10px] pt-3 pb-1 flex items-center justify-between text-[18px] leading-[28px] text-mute">
            {/* Like the league's logo on the other home screens. */}
            <Tap onClick={() => open("leagues")} className="-ml-3 -my-3 pl-3 pr-3 py-3 text-[22px] font-bold text-white whitespace-nowrap">
              {all.league.name}
            </Tap>
            {status}
          </div>
          <div ref={list} className="flex-1 overflow-y-auto pb-2">
            {byLeague.map(({ league: key, games }) => {
              const l = info.get(key);
              return (
                <div key={key}>
                  <div className="h-[40px] pl-3 pt-1 flex items-center text-[18px] text-mute">
                    {l && <LeagueLogo league={l} size={26} />}
                    <span className="ml-2">{l?.name}</span>
                  </div>
                  {games.map((m) => (
                    <Tap
                      key={keyOf(m)}
                      onClick={() => setShown(keyOf(m))}
                      className={`pl-3 pr-[10px] py-[2px] ${m === now ? "bg-white/10" : ""}`}
                    >
                      <div ref={m === now ? selected : undefined}>{m.game ? <ScoreLine game={m.game} teams={teamsOf(m.league)} /> : <OffLine slide={m} />}</div>
                    </Tap>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </Shell>
  );
};

export default All;
