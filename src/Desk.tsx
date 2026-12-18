// One league's screens.
// Screens: home, myteam (full-screen team panel), scores, leaders (categories),
// category (top 10 for one stat), random, picker (teams), periods (which week or day to
// show), odds (season odds overview), oddslist (one of its pages, see odds.tsx), leagues,
// standings (NFL, NBA, NHL: a division, or a conference in playoff order; see standings.tsx).
// Controls: dial turn = move, dial press = open/select, back = up one level,
// top buttons 1-4 = My teams / Scores / Leaders / Random stat, hold 1 = team picker,
// hold 2 = week or day picker, hold 3 = season odds, hold 4 = leagues. In the NFL the button
// above the dial opens the standings, and closes them again; held, it does what DeskThing has
// set for it. On the full screen and the standings a sideways swipe also goes to the next or
// previous team or division.
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { placesOf } from "../shared/places";
import { slidesOf } from "../shared/slides";
import { type DeskState, type Game, MSG, type Team } from "../shared/types";
import { fitSize, textWidth } from "./fit";
import { GameRow, GroupTiles, Header, LeagueLogo, LeagueTiles, Poll, ScoreLine, Shell, Swipe, TEAM_ROTATE_MS, Tap, TeamLogo, TeamPanel, clamp, slideClass, wrap } from "./ui";
import { OddsOverviewRow, OddsPageView, oddsPages, oddsRows } from "./odds";
import { ConferenceTable, DivisionTable, RaceTable, STANDINGS_HEIGHT, type StandingsView, Top25Table, conferencesOf } from "./standings";
import { teamShades } from "./teamColor";
import { type HwAction, useHardware } from "./useHardware";

export type Screen = "home" | "myteam" | "scores" | "leaders" | "category" | "random" | "picker" | "periods" | "odds" | "oddslist" | "leagues" | "standings";
// Dial order on home, and what top buttons 1-4 open.
const TILES: Screen[] = ["myteam", "scores", "leaders", "random"];
const HOLDS: Screen[] = ["picker", "periods", "odds", "leagues"]; // the same buttons, held
const STAT_ROTATE_MS = 15_000; // league leader and random stat on home
const HOME_GAMES = 6; // games listed beside the team panel
const ACTIVE_EVERY_MS = 60_000; // how often to report that the screen is in use

const send = (request: string, payload?: unknown) => DeskThing.send({ type: MSG.SET, request, payload } as any);

// A player in a top 10.
type Stat = { title: string; rank: number; player: string; abbr: string; value: string };

const pickerShown = new Set<string>(); // leagues whose team picker has opened by itself

const Desk: React.FC<{
  desk: DeskState;
  onFavorites: (favorites: string[]) => void;
  visit?: Screen; // opened from All my teams: start on this screen, and go back there instead of home
  visitTeams?: string[]; // and the teams of the game it was opened from, for the standings
  onVisitDone: () => void;
}> = ({ desk, onFavorites, visit, visitTeams, onVisitDone }) => {
  const { league, leagues, teams, groups, leaders, periods, period } = desk;
  const [screen, setScreen] = useState<Screen>("home");
  const [homeIdx, setHomeIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0); // which favorite team is showing
  const [listIdx, setListIdx] = useState(0);
  const [pickIdx, setPickIdx] = useState(0);
  const [group, setGroup] = useState<number | null>(null); // the conference open in the team picker, if it has those
  const [draft, setDraft] = useState<string[]>([]);
  const [rotate, setRotate] = useState(0); // drives the league leader on home
  const [randomSeed, setRandomSeed] = useState(() => Math.random());
  const periodsFrom = useRef<Screen>("home"); // where the week or day picker was opened
  const standingsFrom = useRef<Screen>("home"); // and the standings
  const [standView, setStandView] = useState<StandingsView>("division");
  const [visiting, setVisiting] = useState(!!visit);

  useEffect(() => {
    const t = setInterval(() => {
      setRotate((r) => r + 1);
      setRandomSeed(Math.random());
    }, STAT_ROTATE_MS);
    return () => clearInterval(t);
  }, []);

  // With another week or day picked, tell the PC side about any input. It goes back to the
  // current one after 30 minutes without some.
  const periodPicked = !!period && period.key !== desk.currentPeriod;
  useEffect(() => {
    if (!periodPicked) return;
    let last = 0;
    const onInput = () => {
      if (Date.now() - last < ACTIVE_EVERY_MS) return;
      last = Date.now();
      send("active");
    };
    const events = ["wheel", "keydown", "touchstart", "mousedown"];
    const opts = { capture: true, passive: true } as const;
    events.forEach((e) => window.addEventListener(e, onInput, opts));
    return () => events.forEach((e) => window.removeEventListener(e, onInput, opts));
  }, [periodPicked]);

  const teamMap = useMemo(() => new Map(teams.map((t) => [t.abbr, t] as [string, Team])), [teams]);
  const favorites = useMemo(() => desk.favorites.filter((abbr) => teamMap.has(abbr)), [desk.favorites, teamMap]);
  const favs = useMemo(() => new Set(favorites), [favorites]);

  // Favorites first, and otherwise in the order they came.
  const games = useMemo(() => {
    const isFav = (g: Game) => favs.has(g.home.abbr) || favs.has(g.away.abbr);
    return [...desk.games.filter(isFav), ...desk.games.filter((g) => !isFav(g))];
  }, [desk.games, favs]);

  const oRows = useMemo(() => oddsRows(desk.seasonOdds, favorites), [desk.seasonOdds, favorites]);
  const standings = desk.standings;
  const divisions = standings?.divisions ?? [];
  const conferences = useMemo(() => conferencesOf(standings), [standings]);
  // NFL: the favorites' playoff races, in the order they were picked.
  const races = useMemo(() => (standings?.races ?? []).filter((r) => favorites.includes(r.abbr)).sort((a, b) => favorites.indexOf(a.abbr) - favorites.indexOf(b.abbr)), [standings, favorites]);
  const places = useMemo(() => placesOf(standings), [standings]);
  // Of these divisions, the index of the one holding the earliest-picked favorite, or -1.
  // `first`: teams to look for before the favorites, such as those of the game in view.
  const firstFavDivision = useCallback(
    (list: { d: (typeof divisions)[number]; i: number }[], first: string[] = []) => {
      for (const abbr of [...first, ...favorites]) {
        const hit = list.find(({ d }) => d.rows.some((r) => r.abbr === abbr));
        if (hit) return hit.i;
      }
      return -1;
    },
    [favorites],
  );
  // The standings' views that this league has, in the order a press goes through them.
  const views = useMemo(
    () =>
      [divisions.length ? "division" : "", conferences.length ? "conference" : "", standings?.top25 ? "top25" : "", races.length ? "race" : ""].filter(Boolean) as StandingsView[],
    [divisions.length, conferences.length, standings?.top25, races.length],
  );
  const pageCount = standView === "division" ? divisions.length : standView === "conference" ? conferences.length : standView === "race" ? races.length : 1;
  const oPages = useMemo(() => oddsPages(oRows, favorites), [oRows, favorites]);

  const slides = useMemo(() => slidesOf(desk, favorites), [desk, favorites]);
  const slideNow = wrap(slideIdx, slides.length);
  // On the full screen the dial and a swipe both move to the next or previous team, and the
  // card comes in from that side. 0 until the first move, so opening it only fades in.
  const [slideDir, setSlideDir] = useState(0);
  const step = (dir: number) => {
    setSlideDir(dir);
    setSlideIdx(wrap(slideNow + dir, slides.length));
  };

  // Home moves to the next team every 30 seconds. Opening another screen pauses it.
  useEffect(() => {
    if (screen !== "home" || slides.length < 2) return;
    const t = setTimeout(() => setSlideIdx(slideNow + 1), TEAM_ROTATE_MS);
    return () => clearTimeout(t);
  }, [screen, slides.length, slideNow]);

  const topStat = (i: number): Stat | undefined => leaders[i] && { title: leaders[i].title, rank: 1, ...leaders[i].rows[0] };

  // Random stat: half the time, prefer a favorite team's player if one is in a top 10.
  const randomStat: Stat | undefined = useMemo(() => {
    const all = leaders.filter((l) => !l.poll).flatMap((l) => l.rows.map((r, i) => ({ title: l.title, rank: i + 1, ...r })));
    if (!all.length) return undefined;
    const favPool = all.filter((s) => favs.has(s.abbr));
    const pool = favPool.length && randomSeed < 0.5 ? favPool : all;
    return pool[Math.floor(((randomSeed * 9973) % 1) * pool.length)];
  }, [leaders, favs, randomSeed]);

  // ---------- navigation ----------
  const goHome = useCallback(() => (visiting ? onVisitDone() : setScreen("home")), [visiting, onVisitDone]);

  const open = useCallback(
    (s: Screen) => {
      if (s === "picker") {
        if (!desk.favoritesReady) return; // saved picks not loaded yet
        setDraft(desk.favorites);
        setGroup(null);
        setPickIdx(0);
      }
      if (s === "periods" && (!periods.length || screen === "periods")) return;
      if (s === "standings") {
        // Pressed again, it closes them.
        if (screen === "standings") return standingsFrom.current === "home" ? goHome() : setScreen(standingsFrom.current);
        standingsFrom.current = screen;
        // Start on the division of a favorite in the game in view (on a visit from All my
        // teams, the game it came from), or else of the first favorite picked. College, with no
        // favorite in a conference (or no conferences, in football): the Top 25.
        const game = visiting ? undefined : slides[slideNow]?.game;
        const inView = (visitTeams ?? (game ? [game.away.abbr, game.home.abbr] : [])).filter((abbr) => favorites.includes(abbr));
        const at = firstFavDivision(divisions.map((d, i) => ({ d, i })), inView);
        setStandView(at < 0 && standings?.top25 ? "top25" : "division");
        setListIdx(Math.max(0, at));
        setSlideDir(0);
        setScreen(s);
        return;
      }
      if (s === "random" && screen === "random") setRandomSeed(Math.random());
      setListIdx(0);
      if (s === "periods") {
        periodsFrom.current = screen === "myteam" || screen === "scores" ? screen : "home";
        setListIdx(Math.max(0, periods.findIndex((p) => p.key === period?.key)));
      }
      // Start on the next league, so that holding the button and pressing the dial switches.
      if (s === "leagues") setListIdx(wrap(leagues.findIndex((l) => l.key === league.key) + 1, leagues.length));
      setSlideDir(0);
      setScreen(s);
    },
    [desk.favorites, desk.favoritesReady, periods, period, leagues, league, screen, divisions, firstFavDivision, goHome, visiting, visitTeams, slides, slideNow, favorites, standings],
  );

  const saveFavorites = useCallback(() => {
    send("favorites", { league: league.key, teams: draft });
    onFavorites(draft); // show it right away
    goHome();
  }, [draft, league, onFavorites, goHome]);

  const toggleDraft = (abbr: string) =>
    setDraft((d) => (d.includes(abbr) ? d.filter((x) => x !== abbr) : [...d, abbr]));

  // What the team picker shows: all teams, or the conferences and then the teams of one.
  const choices = useMemo(
    () => (group === null ? teams.filter((t) => !t.extra) : groups[group].teams.map((abbr) => teamMap.get(abbr)).filter((t): t is Team => !!t)),
    [group, groups, teams, teamMap],
  );
  const byGroup = groups.length > 0 && group === null;
  const pickCount = byGroup ? groups.length : choices.length;
  const openGroup = (i: number) => {
    setGroup(i);
    setPickIdx(0);
  };
  // Up one level in the picker. The last step up saves.
  const leavePicker = () => {
    if (group === null) return saveFavorites();
    setPickIdx(group);
    setGroup(null);
  };

  // Before the first paint, so that home doesn't flash by.
  useLayoutEffect(() => {
    if (!visit) return;
    if (visit === "picker") pickerShown.add(league.key);
    open(visit);
  }, []);

  // The first time a league is opened it has no favorites yet, so open the picker.
  useEffect(() => {
    if (!pickerShown.has(league.key) && desk.favoritesReady && desk.favorites.length === 0) {
      pickerShown.add(league.key);
      open("picker");
    }
  }, [desk.favoritesReady, desk.favorites, league, open]);

  const pickPeriod = (key: string | undefined) => {
    if (!key) return;
    send("period", key);
    setSlideIdx(0);
    setListIdx(0);
    // On a visit there is no home to show the picked week or day on.
    setScreen(visiting && periodsFrom.current === "home" ? "scores" : periodsFrom.current);
  };

  const pickLeague = (key: string | undefined) => {
    if (key && key !== league.key) return send("league", key); // its data replaces this one, see App.tsx
    setVisiting(false);
    setScreen("home");
  };

  const openCategory = (i: number) => {
    setListIdx(i);
    setScreen("category");
  };

  const openOdds = (row: number) => {
    setListIdx(Math.max(0, oPages.findIndex((p) => p.row === row)));
    setScreen("oddslist");
  };

  // In the standings: the next division or conference.
  const turnStandings = (dir: number) => {
    setSlideDir(dir);
    setListIdx((i) => wrap(i + dir, pageCount));
  };
  // The next view: from a division to its whole conference and back, or in college between the
  // conferences and the Top 25.
  const nextView = views[(views.indexOf(standView) + 1) % Math.max(1, views.length)];
  const flipStandings = () => {
    if (!nextView || nextView === standView) return;
    if (nextView === "conference") {
      setListIdx(Math.max(0, conferences.indexOf(divisions[clamp(listIdx, divisions.length)]?.conference)));
    } else if (nextView === "division" && standView === "conference") {
      const conference = conferences[clamp(listIdx, conferences.length)];
      const inIt = divisions.map((d, i) => ({ d, i })).filter(({ d }) => d.conference === conference);
      const mine = firstFavDivision(inIt);
      setListIdx(mine >= 0 ? mine : inIt[0]?.i ?? 0);
    } else if (nextView === "division") {
      setListIdx(Math.max(0, firstFavDivision(divisions.map((d, i) => ({ d, i })))));
    } else if (nextView === "race") {
      // The race of a favorite in the conference on screen, if there is one.
      const conference = conferences[clamp(listIdx, conferences.length)];
      const i = races.findIndex((r) => divisions.some((d) => d.conference === conference && d.rows.some((x) => x.abbr === r.abbr)));
      setListIdx(Math.max(0, i));
    } else setListIdx(0);
    setStandView(nextView);
    setSlideDir(0);
  };

  const onAction = (a: HwAction) => {
    if (a.kind === "m") {
      open("standings");
      return;
    }
    if (a.kind === "preset") {
      open((a.long ? HOLDS : TILES)[a.n - 1]);
      return;
    }
    if (a.kind === "back") {
      if (screen === "picker") leavePicker();
      else if (screen === "category") setScreen("leaders"); // listIdx still points at it
      else if (screen === "periods" && periodsFrom.current !== "home") open(periodsFrom.current);
      else if (screen === "standings" && standingsFrom.current !== "home") setScreen(standingsFrom.current);
      else if (screen === "oddslist") {
        setListIdx(oPages[clamp(listIdx, oPages.length)]?.row ?? 0);
        setScreen("odds");
      } else goHome();
      return;
    }
    switch (screen) {
      case "home":
        if (a.kind === "move") setHomeIdx((i) => wrap(i + a.dir, TILES.length));
        else open(TILES[homeIdx]);
        break;
      case "myteam":
        if (a.kind === "move") step(a.dir);
        else open("picker");
        break;
      case "scores":
        if (a.kind === "move") setListIdx((i) => clamp(i + a.step, games.length));
        break;
      case "leaders":
        if (a.kind === "move") setListIdx((i) => clamp(i + a.step, leaders.length));
        else if (leaders.length) openCategory(listIdx);
        break;
      case "category": // the dial flips through the categories
        if (a.kind === "move") setListIdx((i) => wrap(i + a.dir, leaders.length));
        break;
      case "odds":
        if (a.kind === "move") setListIdx((i) => clamp(i + a.step, oRows.length));
        else if (oRows.length) openOdds(listIdx);
        break;
      case "oddslist": // the dial flips through the pages
        if (a.kind === "move") setListIdx((i) => wrap(i + a.dir, oPages.length));
        break;
      case "picker":
        if (a.kind === "move") setPickIdx((i) => wrap(i + a.step, pickCount + 1));
        else if (pickIdx === pickCount) leavePicker();
        else if (byGroup) openGroup(pickIdx);
        else if (choices[pickIdx]) toggleDraft(choices[pickIdx].abbr);
        break;
      case "periods":
        if (a.kind === "move") setListIdx((i) => wrap(i + a.step, periods.length));
        else pickPeriod(periods[listIdx]?.key);
        break;
      case "leagues":
        if (a.kind === "move") setListIdx((i) => wrap(i + a.dir, leagues.length));
        else pickLeague(leagues[listIdx]?.key);
        break;
      case "random":
        setRandomSeed(Math.random());
        break;
      case "standings":
        if (a.kind === "move") turnStandings(a.dir);
        else flipStandings();
        break;
    }
  };
  useHardware(onAction, screen !== "home", desk.scroll, !!standings);

  // Keep the dial highlight visible in scrolling lists.
  const selectedRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [listIdx, pickIdx, screen]);

  // ---------- rendering ----------
  const status = desk.error ? <span className="text-amber-400">Retrying</span> : <span>{desk.updatedText}</span>;

  if (screen === "picker") {
    const header = (
      <Header
        title={group === null ? "Pick your teams" : `${groups[group].name} teams`}
        right={
          <Tap selected={pickIdx === pickCount} onClick={leavePicker} className="h-[48px] px-4 flex items-center rounded-lg font-bold text-white">
            {group === null ? `Done (${draft.length})` : "All conferences"}
          </Tap>
        }
      />
    );
    if (byGroup) {
      return (
        <Shell>
          {header}
          <GroupTiles groups={groups} selected={pickIdx} picked={(g) => g.teams.filter((abbr) => draft.includes(abbr)).length} onPick={openGroup} />
        </Shell>
      );
    }
    // A conference has up to 18 teams, so there is room for names. Few people know hundreds of
    // colleges by their abbreviation.
    const named = group !== null;
    return (
      <Shell>
        {header}
        <div className={`flex-1 grid ${named ? "grid-cols-6 grid-rows-3" : "grid-cols-8 grid-rows-4"}`}>
          {choices.map((t, i) => {
            const on = draft.includes(t.abbr);
            return (
              <Tap
                key={t.abbr}
                selected={i === pickIdx}
                onClick={() => {
                  setPickIdx(i);
                  toggleDraft(t.abbr);
                }}
                className="min-w-0 flex flex-col items-center justify-center"
                style={on ? { background: teamShades(t.color, t.alt).bright } : undefined}
              >
                <TeamLogo team={t} abbr={t.abbr} size={named ? 76 : 54} />
                <span
                  className={`max-w-full truncate mt-1 leading-[23px] ${on ? "font-bold text-white" : "text-mute"}`}
                  style={{ fontSize: named ? fitSize(t.short, 112, 19) : 19 }}
                >
                  {named ? t.short : t.abbr}
                </span>
              </Tap>
            );
          })}
        </div>
      </Shell>
    );
  }

  if (screen === "periods") {
    return (
      <Shell>
        <Header title={league.pickTitle} right={`Now showing ${period?.label ?? ""}`} />
        <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${league.pickerColumns}, minmax(0, 1fr))`, gridAutoRows: "1fr" }}>
          {periods.map((p, i) => {
            const number = /^\d+$/.test(p.big);
            const current = p.key === desk.currentPeriod;
            return (
              <Tap
                key={p.key}
                selected={i === listIdx}
                onClick={() => pickPeriod(p.key)}
                className={`flex flex-col items-center justify-center text-center ${p.key === period?.key ? "bg-line" : ""}`}
              >
                <span className={`font-bold ${number ? "text-[40px] leading-[46px]" : "text-[22px] leading-[46px]"}`}>{p.big}</span>
                <span className={`text-[18px] leading-[23px] ${current ? "text-live" : "text-mute"}`}>{(current && league.nowText) || p.small}</span>
              </Tap>
            );
          })}
        </div>
      </Shell>
    );
  }

  if (screen === "standings") {
    const at = clamp(listIdx, pageCount);
    const division = standView === "division" ? divisions[at] : undefined;
    const conference = standView === "conference" ? conferences[at] : undefined;
    const top25 = standView === "top25" ? standings?.top25 : undefined;
    const race = standView === "race" ? races[at] : undefined;
    const raceName = race && (teamMap.get(race.abbr)?.short ?? race.abbr);
    const title = division ? division.name : conference ? `${conference} playoff picture` : top25 ? top25.title : race ? `${raceName} playoff race` : "Standings";
    const other =
      nextView === "conference"
        ? `the ${division?.conference}`
        : nextView === "top25"
          ? "the Top 25"
          : nextView === "race"
            ? races.length > 1 ? "your teams" : "your team"
            : nextView === "division"
              ? conferences.length ? "divisions" : "conferences"
              : "";
    return (
      <Shell>
        <Header
          title={title}
          right={
            standings && (
              <>
                {views.length > 1 && (
                  <Tap onClick={flipStandings} className="-my-3 py-3">
                    Press for {other}
                  </Tap>
                )}
                {pageCount > 1 && (
                  <span>
                    {at + 1} of {pageCount}
                  </span>
                )}
              </>
            )
          }
        />
        {standings ? (
          // A fixed height: the Car Thing's Chromium 69 doesn't shrink a full-height box to fit
          // under the header, so the last rows would end up below the screen.
          <div className="shrink-0 overflow-hidden" style={{ height: STANDINGS_HEIGHT }}>
          <Swipe onSwipe={turnStandings}>
            <div key={`${standView} ${at}`} className={`w-full h-full flex flex-col ${slideClass(slideDir) || "fade-in"}`}>
              {division && <DivisionTable league={standings.league} division={division} teams={teamMap} favs={favs} />}
              {conference && <ConferenceTable standings={standings} conference={conference} teams={teamMap} favs={favs} />}
              {top25 && <Top25Table top25={top25} teams={teamMap} favs={favs} />}
              {race && <RaceTable standings={standings} race={race} teams={teamMap} />}
            </div>
          </Swipe>
          </div>
        ) : (
          <div className="pt-[150px] text-center text-[30px] text-mute">Loading standings</div>
        )}
      </Shell>
    );
  }

  if (screen === "leagues") {
    return <LeagueTiles title="Pick a league" right={`Now showing ${league.name}`} leagues={leagues} selected={listIdx} current={league.key} onPick={pickLeague} />;
  }

  if (screen === "random") {
    const team = randomStat && teamMap.get(randomStat.abbr);
    return (
      <Shell bleed>
        <Tap
          key={randomSeed}
          onClick={() => setRandomSeed(Math.random())}
          className="fade-in flex-1 flex flex-col justify-between pl-9 pr-[64px] pt-7 pb-8"
          style={{ background: teamShades(team?.color, team?.alt).gradient }}
        >
          <div className="flex items-center justify-between text-[26px]">
            <span className="font-bold">Random stat</span>
            <span className="text-white/75">Press for another</span>
          </div>
          {randomStat ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[170px] leading-[170px] font-bold tracking-[-6px]">{randomStat.value}</span>
                <TeamLogo team={team} abbr={randomStat.abbr} size={190} />
              </div>
              <div>
                <div className="text-[42px] leading-[50px] font-bold">{randomStat.player}</div>
                <div className="text-[26px] leading-[34px] text-white/75">
                  {randomStat.title}, #{randomStat.rank} in the {league.national ? "country" : "league"}
                </div>
              </div>
            </>
          ) : (
            <span className="m-auto text-[30px]">No stats yet</span>
          )}
        </Tap>
      </Shell>
    );
  }

  if (screen === "myteam") {
    const editTeams = (
      <Tap onClick={() => open("picker")} className="-my-3 py-3 font-normal text-white/90 whitespace-nowrap">
        Edit teams
      </Tap>
    );
    return (
      <Shell bleed>
        {slides.length ? (
          <Swipe onSwipe={step}>
            <div key={slideNow} className={`w-full h-full ${slideClass(slideDir)}`}>
              <TeamPanel
                slide={slides[slideNow]}
                teams={teamMap}
                period={period?.label ?? ""}
                periodPicked={periodPicked}
                count={slides.length}
                index={slideNow}
                corner={editTeams}
                blend={desk.cardColors === "blend"}
                places={periodPicked ? undefined : places}
                wide
              />
            </div>
          </Swipe>
        ) : (
          <Tap onClick={() => open("picker")} className="m-auto text-[30px]">
            Press to pick your teams
          </Tap>
        )}
      </Shell>
    );
  }

  if (screen === "scores") {
    return (
      <Shell>
        <Header title={period ? `${period.label} scores` : "Scores"} right={status} bare />
        <div className="flex-1 overflow-y-auto">
          {games.map((g, i) => (
            <div key={g.id} ref={i === listIdx ? selectedRef : undefined}>
              <GameRow game={g} teams={teamMap} selected={i === listIdx} />
            </div>
          ))}
          {!games.length && <div className="pt-[170px] text-center text-[30px] text-mute">{league.emptyText}</div>}
        </div>
      </Shell>
    );
  }

  if (screen === "leaders") {
    return (
      <Shell>
        <Header
          title={leaders.some((l) => l.poll) ? "Rankings and leaders" : "League leaders"}
          right={leaders[listIdx]?.poll ? "Press for the top 25" : "Press for top 10"}
        />
        <div className="flex-1 overflow-y-auto">
          {leaders.map(({ title, rows: [top] }, i) => (
            <div key={title} ref={i === listIdx ? selectedRef : undefined}>
              <Tap selected={i === listIdx} onClick={() => openCategory(i)} className="h-[70px] pl-6 pr-3 flex items-center border-b border-line">
                <span className="text-[22px] text-mute w-[216px] shrink-0">{title}</span>
                <TeamLogo team={teamMap.get(top.abbr)} abbr={top.abbr} size={46} />
                <span className="ml-5 text-[28px] font-bold truncate">{top.player}</span>
                <span className="!ml-auto pl-4 text-[36px] font-bold">{top.value}</span>
              </Tap>
            </div>
          ))}
        </div>
      </Shell>
    );
  }

  if (screen === "category") {
    const list = leaders[clamp(listIdx, leaders.length)];
    return (
      <Shell>
        <Header title={list?.title ?? ""} right={`${listIdx + 1} of ${leaders.length}`} />
        <div key={list?.title} className="fade-in flex-1 flex flex-col">
          {list?.poll && <Poll list={list} teams={teamMap} favs={favs} />}
          {!list?.poll && list?.rows.map((r, i) => {
            const team = teamMap.get(r.abbr);
            return (
              <div
                key={i}
                className="h-[42px] pl-6 pr-3 flex items-center text-[23px]"
                style={favs.has(r.abbr) ? { background: teamShades(team?.color, team?.alt).deep } : undefined}
              >
                <span className="w-[44px] text-mute">{i + 1}</span>
                <TeamLogo team={team} abbr={r.abbr} size={34} />
                <span className="ml-4 font-bold truncate">{r.player}</span>
                <span className="ml-3 text-[20px] text-mute">{r.abbr}</span>
                <span className="!ml-auto text-[26px] font-bold">{r.value}</span>
              </div>
            );
          })}
        </div>
      </Shell>
    );
  }

  if (screen === "odds" || (screen === "oddslist" && !oPages.length)) {
    const odds = desk.seasonOdds;
    return (
      <Shell>
        <Header title="Season odds" right={oRows.length ? `${odds?.source}, ${odds?.updatedText}` : undefined} />
        <div className="flex-1 overflow-y-auto">
          {oRows.map((r, i) => (
            <div key={r.key} ref={i === listIdx ? selectedRef : undefined}>
              <OddsOverviewRow row={r} odds={odds} teams={teamMap} favorites={favorites} selected={i === listIdx} onClick={() => openOdds(i)} />
            </div>
          ))}
          {!oRows.length && (
            <div className="pt-[170px] text-center text-[30px] text-mute">{odds ? "No season odds right now" : "Loading season odds"}</div>
          )}
        </div>
      </Shell>
    );
  }

  if (screen === "oddslist" && desk.seasonOdds) {
    const at = clamp(listIdx, oPages.length);
    const page = oPages[at];
    const row = oRows[page.row];
    return (
      <Shell>
        <Header title={row.title} right={row.list?.partial ? "Favorite's odds not posted" : `${at + 1} of ${oPages.length}`} />
        <div key={at} className="fade-in flex-1 flex flex-col">
          <OddsPageView row={row} part={page.part} odds={desk.seasonOdds} teams={teamMap} favorites={favorites} favs={favs} />
        </div>
      </Shell>
    );
  }

  // ---------- home ----------
  // A long name, like "S. Gilgeous-Alexander", needs the whole line, so its team goes to the next one.
  const statTile = (i: number, title: string, s: Stat | undefined, sub: (s: Stat) => string) => {
    const letters = s?.player.length ?? 0, long = !!s && letters + s.abbr.length > 16;
    return (
      <Tap
        selected={homeIdx === i}
        onClick={() => open(TILES[i])}
        className={`h-[87px] mt-[5px] mr-[10px] ml-[8px] pl-4 pr-[18px] rounded-[20px] bg-card flex flex-col justify-center ${i === 3 ? "mb-[10px]" : ""}`}
      >
        <div className="text-[18px] leading-[22px] text-mute">{title}</div>
        <div className="flex items-center leading-[27px] font-bold">
          <span className={`min-w-0 truncate ${letters > 18 ? "text-[17px]" : "text-[20px]"}`}>
            {s?.player} {!long && <span className="font-normal text-mute">{s?.abbr}</span>}
          </span>
          <span className="!ml-auto pl-2 text-[30px]">{s?.value}</span>
        </div>
        <div className="text-[18px] leading-[22px] text-mute truncate">{s && [long && s.abbr, sub(s)].filter(Boolean).join(" · ")}</div>
      </Tap>
    );
  };
  const listed = games.filter((g) => g !== slides[slideNow]?.game).slice(0, HOME_GAMES);
  // "NFL scores", or just "Scores" where that doesn't fit beside the logo and the time.
  const scoresTitle = `${league.short} scores`;
  const titleFits = textWidth(scoresTitle) * 22 + (leagues.length > 1 ? 36 : 0) + textWidth(desk.error ? "Retrying" : desk.updatedText, false) * 18 + 12 <= 246;

  return (
    <Shell bleed>
      <div className="flex-1 flex">
        <Tap onClick={() => open("myteam")} className="w-[476px] shrink-0 h-screen">
          {slides.length > 0 ? (
            <TeamPanel key={slideNow} slide={slides[slideNow]} teams={teamMap} period={period?.label ?? ""} periodPicked={periodPicked} count={slides.length} index={slideNow} focused={homeIdx === 0} blend={desk.cardColors === "blend"} places={periodPicked ? undefined : places} />
          ) : (
            <div className="pl-[10px] pr-[5px] py-[10px] w-full h-full">
              <div className={`w-full h-full rounded-[24px] bg-card ${homeIdx === 0 ? "dial-focus" : ""}`} />
            </div>
          )}
        </Tap>
        <div className="flex-1 min-w-0 flex flex-col">
          <Tap
            selected={homeIdx === 1}
            onClick={() => open("scores")}
            className="h-[271px] mt-[10px] mr-[48px] mb-[5px] ml-[8px] pl-3 pr-[10px] pt-3 rounded-[20px] bg-card overflow-hidden"
          >
            <div className="flex items-center justify-between text-[18px] leading-[28px] text-mute">
              {/* The league's logo opens the list of leagues. */}
              <Tap
                onClick={(e) => {
                  if (leagues.length < 2) return; // let the tap open the scores
                  e.stopPropagation();
                  open("leagues");
                }}
                className="-ml-3 -my-3 pl-3 pr-3 py-3 flex items-center"
              >
                {leagues.length > 1 && <LeagueLogo league={league} size={28} />}
                <span className={`text-[22px] font-bold text-white whitespace-nowrap ${leagues.length > 1 ? "ml-2" : ""}`}>{titleFits ? scoresTitle : "Scores"}</span>
              </Tap>
              {status}
            </div>
            {listed.map((g) => (
              <ScoreLine key={g.id} game={g} teams={teamMap} />
            ))}
            {!games.length && <div className="pt-4 text-[18px] text-mute">{league.emptyText}</div>}
          </Tap>
          {statTile(2, league.national ? "National leader" : "League leader", leaders.length ? topStat(rotate % leaders.length) : undefined, (s) => s.title)}
          {statTile(3, "Random stat", randomStat, (s) => `#${s.rank} ${s.title}`)}
        </div>
      </div>
    </Shell>
  );
};

export default Desk;
