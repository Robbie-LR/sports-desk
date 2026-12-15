// Car Thing screen for NFL Desk (800x480).
// Screens: home, myteam (full-screen team panel), scores, leaders (categories),
// category (top 10 for one stat), random, picker (teams), weeks (which week to show),
// odds (season odds overview), oddslist (one of its pages, see odds.tsx).
// Controls: dial turn = move, dial press = open/select, back = up one level,
// top buttons 1-4 = My teams / Scores / Leaders / Random stat, hold 1 = team picker,
// hold 2 = week picker, hold 3 = season odds.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { Leader, MSG, NflState, Team } from "../shared/nfl";
import { GameRow, Header, ScoreLine, Slide, Tap, TeamLogo, TeamPanel, categoryName, gameShades } from "./ui";
import { OddsOverviewRow, OddsPageView, oddsPages, oddsRows } from "./odds";
import { teamShades } from "./teamColor";
import { HwAction, useHardware } from "./useHardware";

type Screen = "home" | "myteam" | "scores" | "leaders" | "category" | "random" | "picker" | "weeks" | "odds" | "oddslist";
// Dial order on home, and what top buttons 1-4 open.
const TILES: Screen[] = ["myteam", "scores", "leaders", "random"];
const TEAM_ROTATE_MS = 30_000; // how long each favorite team stays on home
const STAT_ROTATE_MS = 15_000; // league leader and random stat on home
const HOME_GAMES = 6; // games listed beside the team panel
const ACTIVE_EVERY_MS = 60_000; // how often to report that the screen is in use

const wrap = (i: number, n: number) => (n > 0 ? ((i % n) + n) % n : 0);
const clamp = (i: number, n: number) => Math.max(0, Math.min(n - 1, i));

const App: React.FC = () => {
  const [nfl, setNfl] = useState<NflState | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [homeIdx, setHomeIdx] = useState(0);
  const [slideIdx, setSlideIdx] = useState(0); // which favorite team is showing
  const [listIdx, setListIdx] = useState(0);
  const [pickIdx, setPickIdx] = useState(0);
  const [draft, setDraft] = useState<string[]>([]);
  const [rotate, setRotate] = useState(0); // drives the league leader on home
  const [randomSeed, setRandomSeed] = useState(() => Math.random());
  const autoPickerShown = useRef(false);
  const weeksFrom = useRef<Screen>("home"); // where the week picker was opened
  const session = useRef(0);
  // ---------- data from the PC side ----------
  useEffect(() => {
    const off = DeskThing.on(MSG.STATE as any, (data: any) => {
      const next = data?.payload as NflState | undefined;
      // After an update, DeskThing can leave the old copy of the app running on the PC.
      // Both then send data, so only listen to the copy that started last.
      if (!next || !(next.session >= session.current)) return;
      session.current = next.session;
      setNfl(next);
    });
    return () => off();
  }, []);

  // Ask for the data, and ask again if nothing arrives: the first request is lost
  // when the PC side is still starting.
  const loaded = !!nfl?.teams.length;
  useEffect(() => {
    if (loaded) return;
    const ask = () => DeskThing.send({ type: MSG.GET, request: "state" } as any);
    ask();
    const t = setInterval(ask, 3_000);
    return () => clearInterval(t);
  }, [loaded]);

  useEffect(() => {
    const t = setInterval(() => {
      setRotate((r) => r + 1);
      setRandomSeed(Math.random());
    }, STAT_ROTATE_MS);
    return () => clearInterval(t);
  }, []);

  // With another week picked, tell the PC side about any input. It goes back to the
  // current week after 30 minutes without some.
  const weekPicked = !!nfl?.week && nfl.week.key !== nfl.currentWeek;
  useEffect(() => {
    if (!weekPicked) return;
    let last = 0;
    const onInput = () => {
      if (Date.now() - last < ACTIVE_EVERY_MS) return;
      last = Date.now();
      DeskThing.send({ type: MSG.SET, request: "active" } as any);
    };
    const events = ["wheel", "keydown", "touchstart", "mousedown"];
    const opts = { capture: true, passive: true } as const;
    events.forEach((e) => window.addEventListener(e, onInput, opts));
    return () => events.forEach((e) => window.removeEventListener(e, onInput, opts));
  }, [weekPicked]);

  const teams = nfl?.teams ?? [];
  const teamMap = useMemo(() => new Map(teams.map((t) => [t.abbr, t] as [string, Team])), [teams]);
  const favs = useMemo(() => new Set(nfl?.favorites ?? []), [nfl?.favorites]);
  const isFavGame = useCallback(
    (g: { home: { abbr: string }; away: { abbr: string } }) => favs.has(g.home.abbr) || favs.has(g.away.abbr),
    [favs],
  );

  // Favorites first, then live, upcoming, final.
  const games = useMemo(() => {
    const order = { in: 0, pre: 1, post: 2 } as const;
    return [...(nfl?.games ?? [])].sort(
      (a, b) => Number(isFavGame(b)) - Number(isFavGame(a)) || order[a.state] - order[b.state],
    );
  }, [nfl?.games, isFavGame]);
  const topLeaders = useMemo(() => (nfl?.leaders ?? []).filter((l) => l.rank === 1), [nfl?.leaders]);

  const favorites = useMemo(() => (nfl?.favorites ?? []).filter((abbr) => teamMap.has(abbr)), [nfl?.favorites, teamMap]);
  const oRows = useMemo(() => oddsRows(nfl?.seasonOdds, favorites), [nfl?.seasonOdds, favorites]);
  const oPages = useMemo(() => oddsPages(oRows, favorites), [oRows, favorites]);

  // One panel per favorite team's game, in the order the teams were picked. Two
  // favorites playing each other share one panel. If any favorite is off this week, one
  // last panel shows every team on bye. With no favorites, show a live game (or the first one).
  const slides: Slide[] = useMemo(() => {
    if (!favorites.length) return games.length ? [{ game: games[0] }] : [];
    const out: Slide[] = [];
    const off: string[] = [];
    for (const abbr of favorites) {
      const game = games.find((g) => g.home.abbr === abbr || g.away.abbr === abbr);
      if (!game) off.push(abbr);
      else if (!out.some((s) => s.game === game)) out.push({ game });
    }
    if (off.length) {
      // ESPN lists no byes in the playoffs, so there it's just the favorites not playing.
      const byes = nfl?.byes ?? [];
      const all = [...byes, ...off.filter((abbr) => !byes.includes(abbr))];
      out.push({ off: all.map((abbr) => teamMap.get(abbr)).filter((t): t is Team => !!t), bye: byes.length > 0 });
    }
    return out;
  }, [favorites, nfl?.byes, teamMap, games]);
  const slideNow = wrap(slideIdx, slides.length);

  // Home moves to the next team every 30 seconds. Opening another screen pauses it.
  useEffect(() => {
    if (screen !== "home" || slides.length < 2) return;
    const t = setTimeout(() => setSlideIdx(slideNow + 1), TEAM_ROTATE_MS);
    return () => clearTimeout(t);
  }, [screen, slides.length, slideNow]);

  // Random stat: half the time, prefer a favorite team's player if one is in a top 10.
  const randomLeader: Leader | undefined = useMemo(() => {
    const all = nfl?.leaders ?? [];
    if (!all.length) return undefined;
    const favPool = all.filter((l) => favs.has(l.teamAbbr));
    const pool = favPool.length && randomSeed < 0.5 ? favPool : all;
    return pool[Math.floor(((randomSeed * 9973) % 1) * pool.length)];
  }, [nfl?.leaders, favs, randomSeed]);

  // ---------- navigation ----------
  const open = useCallback(
    (s: Screen) => {
      if (s === "picker") {
        if (!nfl?.favoritesReady) return; // saved picks not loaded yet
        setDraft(nfl?.favorites ?? []);
        setPickIdx(0);
      }
      if (s === "weeks" && (!nfl?.weeks.length || screen === "weeks")) return;
      if (s === "random" && screen === "random") setRandomSeed(Math.random());
      setListIdx(0);
      if (s === "weeks") {
        weeksFrom.current = screen === "myteam" || screen === "scores" ? screen : "home";
        setListIdx(Math.max(0, (nfl?.weeks ?? []).findIndex((w) => w.key === nfl?.week?.key)));
      }
      setScreen(s);
    },
    [nfl?.favorites, nfl?.favoritesReady, nfl?.weeks, nfl?.week, screen],
  );

  const saveFavorites = useCallback(() => {
    DeskThing.send({ type: MSG.SET, request: "favorites", payload: draft } as any);
    setNfl((n) => (n ? { ...n, favorites: draft } : n)); // show it right away
    setScreen("home");
  }, [draft]);

  const toggleDraft = (abbr: string) =>
    setDraft((d) => (d.includes(abbr) ? d.filter((x) => x !== abbr) : [...d, abbr]));

  // First run: no favorites yet, so open the picker once teams have loaded.
  useEffect(() => {
    if (!autoPickerShown.current && nfl?.favoritesReady && teams.length && nfl.favorites.length === 0) {
      autoPickerShown.current = true;
      open("picker");
    }
  }, [nfl, teams.length, open]);

  const pickWeek = (key: string | undefined) => {
    if (!key) return;
    DeskThing.send({ type: MSG.SET, request: "week", payload: key } as any);
    setSlideIdx(0);
    setListIdx(0);
    setScreen(weeksFrom.current);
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
    if (!loaded) return;
    if (a.kind === "preset") {
      if (a.n === 1) open(a.long ? "picker" : "myteam");
      else if (a.n === 2 && a.long) open("weeks");
      else if (a.n === 3 && a.long) open("odds");
      else open(TILES[a.n - 1]);
      return;
    }
    if (a.kind === "back") {
      if (screen === "picker") saveFavorites();
      else if (screen === "category") setScreen("leaders"); // listIdx still points at it
      else if (screen === "weeks") open(weeksFrom.current);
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
        if (a.kind === "move") setListIdx((i) => clamp(i + a.dir, games.length));
        break;
      case "leaders":
        if (a.kind === "move") setListIdx((i) => clamp(i + a.dir, topLeaders.length));
        else if (topLeaders.length) openCategory(listIdx);
        break;
      case "category": // the dial flips through the categories
        if (a.kind === "move") setListIdx((i) => wrap(i + a.dir, topLeaders.length));
        break;
      case "odds":
        if (a.kind === "move") setListIdx((i) => clamp(i + a.dir, oRows.length));
        else if (oRows.length) openOdds(listIdx);
        break;
      case "oddslist": // the dial flips through the pages
        if (a.kind === "move") setListIdx((i) => wrap(i + a.dir, oPages.length));
        break;
      case "picker":
        if (a.kind === "move") setPickIdx((i) => wrap(i + a.dir, teams.length + 1));
        else if (pickIdx === teams.length) saveFavorites();
        else if (teams[pickIdx]) toggleDraft(teams[pickIdx].abbr);
        break;
      case "weeks":
        if (a.kind === "move") setListIdx((i) => wrap(i + a.dir, nfl?.weeks.length ?? 0));
        else pickWeek(nfl?.weeks[listIdx]?.key);
        break;
      case "random":
        setRandomSeed(Math.random());
        break;
    }
  };
  useHardware(onAction, screen !== "home");

  // Keep the dial highlight visible in scrolling lists.
  const selectedRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [listIdx, pickIdx, screen]);

  // ---------- rendering ----------
  const status = nfl?.error ? (
    <span className="text-amber-400">Retrying</span>
  ) : (
    <span>{nfl?.updatedText}</span>
  );

  if (!nfl || !nfl.teams.length) {
    return (
      <Shell>
        <div className="flex-1 flex items-center justify-center text-[30px] text-mute">{nfl?.error ?? "Loading NFL data"}</div>
      </Shell>
    );
  }

  if (screen === "picker") {
    return (
      <Shell>
        <Header
          title="Pick your teams"
          right={
            <Tap selected={pickIdx === teams.length} onClick={saveFavorites} className="h-[48px] px-4 flex items-center rounded-lg font-bold text-white">
              Done ({draft.length})
            </Tap>
          }
        />
        <div className="flex-1 grid grid-cols-8 grid-rows-4">
          {teams.map((t, i) => {
            const on = draft.includes(t.abbr);
            return (
              <Tap
                key={t.abbr}
                selected={i === pickIdx}
                onClick={() => {
                  setPickIdx(i);
                  toggleDraft(t.abbr);
                }}
                className="flex flex-col items-center justify-center"
                style={on ? { background: teamShades(t.color, t.alt).bright } : undefined}
              >
                <TeamLogo team={t} abbr={t.abbr} size={54} />
                <span className={`mt-1 text-[19px] leading-[23px] ${on ? "font-bold text-white" : "text-mute"}`}>{t.abbr}</span>
              </Tap>
            );
          })}
        </div>
      </Shell>
    );
  }

  if (screen === "weeks") {
    return (
      <Shell>
        <Header title="Pick a week" right={`Now showing ${nfl.week?.label ?? ""}`} />
        <div className="flex-1 grid grid-cols-6" style={{ gridAutoRows: "1fr" }}>
          {nfl.weeks.map((w, i) => {
            const number = /^Week \d+$/.test(w.label);
            const current = w.key === nfl.currentWeek;
            return (
              <Tap
                key={w.key}
                selected={i === listIdx}
                onClick={() => pickWeek(w.key)}
                className={`flex flex-col items-center justify-center text-center ${w.key === nfl.week?.key ? "bg-line" : ""}`}
              >
                <span className={`font-bold ${number ? "text-[40px] leading-[46px]" : "text-[22px] leading-[46px]"}`}>
                  {number ? w.label.slice(5) : w.label}
                </span>
                <span className={`text-[18px] leading-[23px] ${current ? "text-live" : "text-mute"}`}>{current ? "This week" : w.dates}</span>
              </Tap>
            );
          })}
        </div>
      </Shell>
    );
  }

  if (screen === "random") {
    const team = randomLeader && teamMap.get(randomLeader.teamAbbr);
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
          {randomLeader ? (
            <>
              <div className="flex items-center justify-between">
                <span className="text-[170px] leading-[170px] font-bold tracking-[-6px]">{randomLeader.value}</span>
                <TeamLogo team={team} abbr={randomLeader.teamAbbr} size={190} />
              </div>
              <div>
                <div className="text-[42px] leading-[50px] font-bold">{randomLeader.player}</div>
                <div className="text-[26px] leading-[34px] text-white/75">
                  {categoryName(randomLeader.category)}, #{randomLeader.rank} in the league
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
          <TeamPanel key={slideNow} slide={slides[slideNow]} teams={teamMap} week={nfl.week?.label ?? ""} weekPicked={weekPicked} count={slides.length} index={slideNow} corner={editTeams} wide />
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
        <Header title={nfl.week ? `${nfl.week.label} scores` : "Scores"} right={status} />
        <div className="flex-1 overflow-y-auto">
          {games.map((g, i) => {
            return (
              <div key={g.id} ref={i === listIdx ? selectedRef : undefined} className="relative">
                <GameRow game={g} teams={teamMap} tint={gameShades(g, teamMap).deep} />
                {i === listIdx && <div className="dial-focus absolute top-0 left-0 w-full h-full pointer-events-none" />}
              </div>
            );
          })}
          {!games.length && <div className="pt-[170px] text-center text-[30px] text-mute">No games this week</div>}
        </div>
      </Shell>
    );
  }

  if (screen === "leaders") {
    return (
      <Shell>
        <Header title="League leaders" right="Press for top 10" />
        <div className="flex-1 overflow-y-auto">
          {topLeaders.map((l, i) => (
            <div key={l.category} ref={i === listIdx ? selectedRef : undefined}>
              <Tap selected={i === listIdx} onClick={() => openCategory(i)} className="h-[70px] pl-6 pr-3 flex items-center border-b border-line">
                <span className="text-[22px] text-mute w-[216px] shrink-0">{categoryName(l.category)}</span>
                <TeamLogo team={teamMap.get(l.teamAbbr)} abbr={l.teamAbbr} size={46} />
                <span className="ml-5 text-[28px] font-bold truncate">{l.player}</span>
                <span className="!ml-auto pl-4 text-[36px] font-bold">{l.value}</span>
              </Tap>
            </div>
          ))}
        </div>
      </Shell>
    );
  }

  if (screen === "category") {
    const name = topLeaders[clamp(listIdx, topLeaders.length)]?.category ?? "";
    return (
      <Shell>
        <Header title={categoryName(name)} right={`${listIdx + 1} of ${topLeaders.length}`} />
        <div key={name} className="fade-in flex-1 flex flex-col">
          {nfl.leaders
            .filter((l) => l.category === name)
            .map((l) => {
              const team = teamMap.get(l.teamAbbr);
              return (
                <div
                  key={l.rank}
                  className="h-[42px] pl-6 pr-3 flex items-center text-[23px]"
                  style={favs.has(l.teamAbbr) ? { background: teamShades(team?.color, team?.alt).deep } : undefined}
                >
                  <span className="w-[44px] text-mute">{l.rank}</span>
                  <TeamLogo team={team} abbr={l.teamAbbr} size={34} />
                  <span className="ml-4 font-bold truncate">{l.player}</span>
                  <span className="ml-3 text-[20px] text-mute">{l.teamAbbr}</span>
                  <span className="!ml-auto text-[26px] font-bold">{l.value}</span>
                </div>
              );
            })}
        </div>
      </Shell>
    );
  }

  if (screen === "odds" || (screen === "oddslist" && !oPages.length)) {
    const odds = nfl.seasonOdds;
    return (
      <Shell>
        <Header title="Season odds" right={oRows.length ? `${odds?.source}, ${odds?.updatedText}` : undefined} />
        <div className="flex-1 overflow-y-auto">
          {oRows.map((r, i) => (
            <div key={r.key} ref={i === listIdx ? selectedRef : undefined}>
              <OddsOverviewRow row={r} teams={teamMap} favorites={favorites} selected={i === listIdx} onClick={() => openOdds(i)} />
            </div>
          ))}
          {!oRows.length && (
            <div className="pt-[170px] text-center text-[30px] text-mute">{odds ? "No season odds right now" : "Loading season odds"}</div>
          )}
        </div>
      </Shell>
    );
  }

  if (screen === "oddslist" && nfl.seasonOdds) {
    const at = clamp(listIdx, oPages.length);
    const page = oPages[at];
    const row = oRows[page.row];
    return (
      <Shell>
        <Header title={row.title} right={row.list?.partial ? "Favorite's odds not posted" : `${at + 1} of ${oPages.length}`} />
        <div key={at} className="fade-in flex-1 flex flex-col">
          <OddsPageView row={row} part={page.part} odds={nfl.seasonOdds} teams={teamMap} favorites={favorites} favs={favs} />
        </div>
      </Shell>
    );
  }

  // ---------- home ----------
  const leader = topLeaders.length ? topLeaders[rotate % topLeaders.length] : undefined;
  const statTile = (i: number, title: string, l: Leader | undefined, sub: (l: Leader) => string) => (
    <Tap selected={homeIdx === i} onClick={() => open(TILES[i])} className="h-[97px] pl-5 pr-6 flex items-center border-t border-line">
      <div className="min-w-0">
        <div className="text-[18px] leading-[22px] text-mute">{title}</div>
        <div className="text-[20px] leading-[27px] font-bold truncate">
          {l?.player} <span className="font-normal text-mute">{l?.teamAbbr}</span>
        </div>
        <div className="text-[18px] leading-[22px] text-mute truncate">{l && sub(l)}</div>
      </div>
      <span className="!ml-auto pl-2 text-[30px] font-bold">{l?.value}</span>
    </Tap>
  );

  return (
    <Shell bleed>
      <div className="flex-1 flex">
        <Tap onClick={() => open("myteam")} className="relative w-[476px] shrink-0 h-screen">
          {slides.length > 0 && (
            <TeamPanel key={slideNow} slide={slides[slideNow]} teams={teamMap} week={nfl.week?.label ?? ""} weekPicked={weekPicked} count={slides.length} index={slideNow} />
          )}
          {homeIdx === 0 && <div className="dial-focus absolute top-0 left-0 w-full h-full pointer-events-none" />}
        </Tap>
        <div className="flex-1 min-w-0 flex flex-col">
          <Tap selected={homeIdx === 1} onClick={() => open("scores")} className="h-[286px] mr-[48px] pl-5 pr-[10px] pt-5">
            <div className="flex items-center justify-between text-[18px] leading-[28px] text-mute">
              <span className="text-[22px] font-bold text-white">Scores</span>
              {status}
            </div>
            {games
              .filter((g) => g !== slides[slideNow]?.game)
              .slice(0, HOME_GAMES)
              .map((g) => (
                <ScoreLine key={g.id} game={g} />
              ))}
          </Tap>
          {statTile(2, "League leader", leader, (l) => categoryName(l.category))}
          {statTile(3, "Random stat", randomLeader, (l) => `#${l.rank} ${categoryName(l.category)}`)}
        </div>
      </div>
    </Shell>
  );
};

// The Car Thing's dial overhangs the screen. Measured on the device: it hides the
// last 48px on the right, from 40px to 280px down. So content stops 48px short of
// the edge, except on home, where the two stat tiles sit below the dial.
// `bleed` is for screens that place their own content around the dial.
const Shell: React.FC<{ children: React.ReactNode; bleed?: boolean }> = ({ children, bleed }) => (
  <div className={`w-screen h-screen bg-ink text-white flex flex-col overflow-hidden select-none font-sans ${bleed ? "" : "pr-[48px]"}`}>
    {children}
  </div>
);

export default App;