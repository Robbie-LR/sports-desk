// One league's screens.
// Screens: home, myteam (full-screen team panel), scores, leaders (categories),
// category (top 10 for one stat), random, picker (teams), periods (which week or day to
// show), odds (season odds overview), oddslist (one of its pages, see odds.tsx), leagues.
// Controls: dial turn = move, dial press = open/select, back = up one level,
// top buttons 1-4 = My teams / Scores / Leaders / Random stat, hold 1 = team picker,
// hold 2 = week or day picker, hold 3 = season odds, hold 4 = leagues.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { type DeskState, type Game, MSG, type Team } from "../shared/types";
import { GameRow, GroupLogo, Header, LeagueLogo, Poll, ScoreLine, Shell, type Slide, Tap, TeamLogo, TeamPanel, gameShades } from "./ui";
import { OddsOverviewRow, OddsPageView, oddsPages, oddsRows } from "./odds";
import { teamShades } from "./teamColor";
import { type HwAction, useHardware } from "./useHardware";

type Screen = "home" | "myteam" | "scores" | "leaders" | "category" | "random" | "picker" | "periods" | "odds" | "oddslist" | "leagues";
// Dial order on home, and what top buttons 1-4 open.
const TILES: Screen[] = ["myteam", "scores", "leaders", "random"];
const HOLDS: Screen[] = ["picker", "periods", "odds", "leagues"]; // the same buttons, held
const TEAM_ROTATE_MS = 30_000; // how long each favorite team stays on home
const STAT_ROTATE_MS = 15_000; // league leader and random stat on home
const HOME_GAMES = 6; // games listed beside the team panel
const ACTIVE_EVERY_MS = 60_000; // how often to report that the screen is in use

const wrap = (i: number, n: number) => (n > 0 ? ((i % n) + n) % n : 0);
const clamp = (i: number, n: number) => Math.max(0, Math.min(n - 1, i));
const plays = (g: Game, abbr: string) => g.home.abbr === abbr || g.away.abbr === abbr;
const send = (request: string, payload?: unknown) => DeskThing.send({ type: MSG.SET, request, payload } as any);

// A player in a top 10.
type Stat = { title: string; rank: number; player: string; abbr: string; value: string };

const pickerShown = new Set<string>(); // leagues whose team picker has opened by itself

const Desk: React.FC<{ desk: DeskState; onFavorites: (favorites: string[]) => void }> = ({ desk, onFavorites }) => {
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
  const oPages = useMemo(() => oddsPages(oRows, favorites), [oRows, favorites]);

  // One panel per favorite team's game, in the order the teams were picked. Two
  // favorites playing each other share one panel. If any favorite is off this week, one
  // last panel shows every team on bye. With no favorites, show a live game (or the first one).
  const slides: Slide[] = useMemo(() => {
    if (!favorites.length) return games.length ? [{ game: games[0] }] : [];
    const out: Slide[] = [];
    const off: string[] = [];
    for (const abbr of favorites) {
      const repeat = desk.repeats[abbr]; // it plays more than once
      const now = games.find((g) => (repeat ? g.id === repeat : plays(g, abbr)));
      const game = now ?? desk.nextGames.find((g) => plays(g, abbr));
      if (!game) off.push(abbr);
      else if (!out.some((s) => s.game === game)) out.push({ game, next: !now });
    }
    if (off.length) {
      // ESPN lists no byes in the playoffs, so there it's just the favorites not playing.
      const all = [...desk.byes, ...off.filter((abbr) => !desk.byes.includes(abbr))];
      out.push({ off: all.map((abbr) => teamMap.get(abbr)).filter((t): t is Team => !!t), bye: desk.byes.length > 0 });
    }
    return out;
  }, [favorites, desk.byes, desk.nextGames, desk.repeats, teamMap, games]);
  const slideNow = wrap(slideIdx, slides.length);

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
  const open = useCallback(
    (s: Screen) => {
      if (s === "picker") {
        if (!desk.favoritesReady) return; // saved picks not loaded yet
        setDraft(desk.favorites);
        setGroup(null);
        setPickIdx(0);
      }
      if (s === "periods" && (!periods.length || screen === "periods")) return;
      if (s === "random" && screen === "random") setRandomSeed(Math.random());
      setListIdx(0);
      if (s === "periods") {
        periodsFrom.current = screen === "myteam" || screen === "scores" ? screen : "home";
        setListIdx(Math.max(0, periods.findIndex((p) => p.key === period?.key)));
      }
      // Start on the next league, so that holding the button and pressing the dial switches.
      if (s === "leagues") setListIdx(wrap(leagues.findIndex((l) => l.key === league.key) + 1, leagues.length));
      setScreen(s);
    },
    [desk.favorites, desk.favoritesReady, periods, period, leagues, league, screen],
  );

  const saveFavorites = useCallback(() => {
    send("favorites", { league: league.key, teams: draft });
    onFavorites(draft); // show it right away
    setScreen("home");
  }, [draft, league, onFavorites]);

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
    setScreen(periodsFrom.current);
  };

  const pickLeague = (key: string | undefined) => {
    if (key && key !== league.key) send("league", key); // its data replaces this one, see App.tsx
    else setScreen("home");
  };

  const openCategory = (i: number) => {
    setListIdx(i);
    setScreen("category");
  };

  const openOdds = (row: number) => {
    setListIdx(Math.max(0, oPages.findIndex((p) => p.row === row)));
    setScreen("oddslist");
  };

  const onAction = (a: HwAction) => {
    if (a.kind === "preset") {
      open((a.long ? HOLDS : TILES)[a.n - 1]);
      return;
    }
    if (a.kind === "back") {
      if (screen === "picker") leavePicker();
      else if (screen === "category") setScreen("leaders"); // listIdx still points at it
      else if (screen === "periods") open(periodsFrom.current);
      else if (screen === "oddslist") {
        setListIdx(oPages[clamp(listIdx, oPages.length)]?.row ?? 0);
        setScreen("odds");
      } else setScreen("home");
      return;
    }
    switch (screen) {
      case "home":
        if (a.kind === "move") setHomeIdx((i) => wrap(i + a.dir, TILES.length));
        else open(TILES[homeIdx]);
        break;
      case "myteam":
        if (a.kind === "move") setSlideIdx(wrap(slideNow + a.dir, slides.length));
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
    }
  };
  useHardware(onAction, screen !== "home", desk.scroll);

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
          <div className="flex-1 grid grid-cols-4" style={{ gridAutoRows: "1fr" }}>
            {groups.map((g, i) => {
              const picked = g.teams.filter((abbr) => draft.includes(abbr)).length;
              return (
                <Tap
                  key={g.name}
                  selected={i === pickIdx}
                  onClick={() => openGroup(i)}
                  className={`flex flex-col items-center justify-center ${picked ? "bg-line" : ""}`}
                >
                  <GroupLogo group={g} size={72} />
                  <span className="mt-1 text-[20px] leading-[25px] font-bold">{g.name}</span>
                  <span className="text-[18px] leading-[22px] text-mute">{picked ? `${picked} picked` : `${g.teams.length} teams`}</span>
                </Tap>
              );
            })}
          </div>
        </Shell>
      );
    }
    // A conference has up to 18 teams, so there is room for names. Few people know all 138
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
                  className={`max-w-full truncate mt-1 leading-[23px] ${named && t.short.length > 12 ? "text-[17px]" : "text-[19px]"} ${on ? "font-bold text-white" : "text-mute"}`}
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
                <span className={`text-[18px] leading-[23px] ${current ? "text-live" : "text-mute"}`}>{current ? league.nowText : p.small}</span>
              </Tap>
            );
          })}
        </div>
      </Shell>
    );
  }

  if (screen === "leagues") {
    return (
      <Shell>
        <Header title="Pick a league" right={`Now showing ${league.name}`} />
        <div className="flex-1 grid" style={{ gridTemplateColumns: `repeat(${Math.min(leagues.length, 4)}, minmax(0, 1fr))` }}>
          {leagues.map((l, i) => (
            <Tap
              key={l.key}
              selected={i === listIdx}
              onClick={() => pickLeague(l.key)}
              className={`flex flex-col items-center justify-center ${l.key === league.key ? "bg-line" : ""}`}
            >
              <LeagueLogo league={l} size={150} />
              <span className="mt-5 text-[30px] leading-[36px] font-bold text-center">{l.name}</span>
            </Tap>
          ))}
        </div>
      </Shell>
    );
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
      <Tap onClick={() => open("picker")} className="-my-3 py-3 font-normal text-white/75 whitespace-nowrap">
        Edit teams
      </Tap>
    );
    return (
      <Shell bleed>
        {slides.length ? (
          <TeamPanel key={slideNow} slide={slides[slideNow]} teams={teamMap} period={period?.label ?? ""} periodPicked={periodPicked} count={slides.length} index={slideNow} corner={editTeams} wide />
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
        <Header title={period ? `${period.label} scores` : "Scores"} right={status} />
        <div className="flex-1 overflow-y-auto">
          {games.map((g, i) => {
            return (
              <div key={g.id} ref={i === listIdx ? selectedRef : undefined} className="relative">
                <GameRow game={g} teams={teamMap} tint={gameShades(g, teamMap).deep} />
                {i === listIdx && <div className="dial-focus absolute top-0 left-0 w-full h-full pointer-events-none" />}
              </div>
            );
          })}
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
  const statTile = (i: number, title: string, s: Stat | undefined, sub: (s: Stat) => string) => (
    <Tap selected={homeIdx === i} onClick={() => open(TILES[i])} className="h-[97px] pl-5 pr-6 flex items-center border-t border-line">
      <div className="min-w-0">
        <div className="text-[18px] leading-[22px] text-mute">{title}</div>
        <div className="text-[20px] leading-[27px] font-bold truncate">
          {s?.player} <span className="font-normal text-mute">{s?.abbr}</span>
        </div>
        <div className="text-[18px] leading-[22px] text-mute truncate">{s && sub(s)}</div>
      </div>
      <span className="!ml-auto pl-2 text-[30px] font-bold">{s?.value}</span>
    </Tap>
  );
  const listed = games.filter((g) => g !== slides[slideNow]?.game).slice(0, HOME_GAMES);

  return (
    <Shell bleed>
      <div className="flex-1 flex">
        <Tap onClick={() => open("myteam")} className="relative w-[476px] shrink-0 h-screen">
          {slides.length > 0 && (
            <TeamPanel key={slideNow} slide={slides[slideNow]} teams={teamMap} period={period?.label ?? ""} periodPicked={periodPicked} count={slides.length} index={slideNow} />
          )}
          {homeIdx === 0 && <div className="dial-focus absolute top-0 left-0 w-full h-full pointer-events-none" />}
        </Tap>
        <div className="flex-1 min-w-0 flex flex-col">
          <Tap selected={homeIdx === 1} onClick={() => open("scores")} className="h-[286px] mr-[48px] pl-5 pr-[10px] pt-5">
            <div className="flex items-center justify-between text-[18px] leading-[28px] text-mute">
              {/* The league's logo opens the list of leagues. */}
              <Tap
                onClick={(e) => {
                  if (leagues.length < 2) return; // let the tap open the scores
                  e.stopPropagation();
                  open("leagues");
                }}
                className="-ml-5 -my-3 pl-5 pr-3 py-3 flex items-center"
              >
                {leagues.length > 1 && <LeagueLogo league={league} size={28} />}
                <span className={`text-[22px] font-bold text-white ${leagues.length > 1 ? "ml-2" : ""}`}>Scores</span>
              </Tap>
              {status}
            </div>
            {listed.map((g) => (
              <ScoreLine key={g.id} game={g} />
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
