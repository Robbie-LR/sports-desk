// Car Thing screen for Sports Desk (800x480): receives the data and shows the league it is
// about, or the favorites of all leagues. The screens themselves are in Desk.tsx and All.tsx.
import React, { useEffect, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { type AllState, type DeskState, MSG } from "../shared/types";
import All from "./All";
import { AlertLayer } from "./Alerts";
import Desk, { type Screen } from "./Desk";
import { Shell } from "./ui";

type State = DeskState | AllState;
// A league's screen opened from All my teams, which it goes back to.
type Visit = { league: string; screen: Screen; teams?: string[] }; // teams: the game in view, to start the standings on

const openLeague = (key: string) => DeskThing.send({ type: MSG.SET, request: "league", payload: key } as any);

// NFL alerts show over every screen. See Alerts.tsx.
const App: React.FC = () => (
  <>
    <Screens />
    <AlertLayer />
  </>
);

const Screens: React.FC = () => {
  const [{ state, visit }, setView] = useState<{ state: State | null; visit: Visit | null }>({ state: null, visit: null });
  const session = useRef(0);
  const home = useRef(""); // the key of All my teams

  useEffect(() => {
    const off = DeskThing.on(MSG.STATE as any, (data: any) => {
      const next = data?.payload as State | undefined;
      // After an update, DeskThing can leave the old copy of the app running on the PC.
      // Both then send data, so only listen to the copy that started last.
      if (!next || !(next.session >= session.current)) return;
      session.current = next.session;
      if ("mine" in next) home.current = next.league.key;
      setView((v) => {
        // The visit is over once something else is shown. Until its league has arrived, more
        // data for All my teams can still come in.
        const over = v.state?.league.key === v.visit?.league && next.league.key !== v.visit?.league;
        return { state: next, visit: over ? null : v.visit };
      });
    });
    return () => off();
  }, []);

  // Say that the app was opened, then keep asking until there is something to show: the
  // first message is lost when the PC side is still starting.
  const opened = !!state;
  const loaded = !!state && ("mine" in state ? state.favoritesReady && (state.mine.length > 0 || !state.loading) : state.teams.length > 0);
  useEffect(() => {
    if (loaded) return;
    const ask = () => DeskThing.send({ type: MSG.GET, request: opened ? "state" : "open" } as any);
    ask();
    const t = setInterval(ask, 3_000);
    return () => clearInterval(t);
  }, [opened, loaded]);

  if (!state || !loaded) {
    const what = !state ? "sports data" : "mine" in state ? "your teams" : `${state.league.name} data`;
    return (
      <Shell>
        <div className="flex-1 flex items-center justify-center text-[30px] text-mute">{state?.error ?? `Loading ${what}`}</div>
      </Shell>
    );
  }
  if ("mine" in state) {
    return (
      <All
        all={state}
        onLeague={(key) => {
          setView((v) => ({ ...v, visit: null }));
          openLeague(key);
        }}
        onVisit={(league, screen, teams) => {
          setView((v) => ({ ...v, visit: { league, screen, teams } }));
          openLeague(league);
        }}
      />
    );
  }
  // The key makes a different league start fresh, on its home screen.
  return (
    <Desk
      key={state.league.key}
      desk={state}
      visit={visit?.league === state.league.key ? visit.screen : undefined}
      visitTeams={visit?.league === state.league.key ? visit.teams : undefined}
      onVisitDone={() => openLeague(home.current)}
      onFavorites={(favorites) => setView((v) => (v.state && !("mine" in v.state) ? { ...v, state: { ...v.state, favorites } } : v))}
    />
  );
};

export default App;
