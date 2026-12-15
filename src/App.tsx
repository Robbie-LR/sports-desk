// Car Thing screen for NFL Desk (800x480).
// Screens: home (4 tiles + Teams button), myteam, scores, leaders, random, picker.
// Controls: dial turn = move, dial press = open/select, back = home,
// top buttons 1-4 = My team / Scores / Leaders / Random stat, hold 1 = team picker.
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { Leader, MSG, NflState, Team } from "../shared/nfl";
import { GameRow, Header, TeamLogo, stateColor, statusText } from "./ui";
import { HwAction, useHardware } from "./useHardware";

type Screen = "home" | "myteam" | "scores" | "leaders" | "random" | "picker";
const TILES: Screen[] = ["myteam", "scores", "leaders", "random"];
const HOME_TEAMS_BUTTON = TILES.length; // dial index of the "Teams" header button
const ROTATE_MS = 20_000;

const wrap = (i: number, n: number) => ((i % n) + n) % n;
const clamp = (i: number, n: number) => Math.max(0, Math.min(n - 1, i));

const App: React.FC = () => {
  const [nfl, setNfl] = useState<NflState | null>(null);
  const [screen, setScreen] = useState<Screen>("home");
  const [homeIdx, setHomeIdx] = useState(0);
  const [listIdx, setListIdx] = useState(0);
  const [pickIdx, setPickIdx] = useState(0);
  const [draft, setDraft] = useState<string[]>([]);
  const [rotate, setRotate] = useState(0); // drives the Leaders tile rotation
  const [randomSeed, setRandomSeed] = useState(() => Math.random());
  const autoPickerShown = useRef(false);

  // ---------- data from the PC side ----------
  useEffect(() => {
    const off = DeskThing.on(MSG.STATE as any, (data: any) => {
      if (data?.payload) setNfl(data.payload as NflState);
    });
    DeskThing.send({ type: MSG.GET, request: "state" } as any);
    return () => off();
  }, []);

  useEffect(() => {
    const t = setInterval(() => {
      setRotate((r) => r + 1);
      setRandomSeed(Math.random());
    }, ROTATE_MS);
    return () => clearInterval(t);
  }, []);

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
  const favGames = useMemo(() => games.filter(isFavGame), [games, isFavGame]);
  const topLeaders = useMemo(() => (nfl?.leaders ?? []).filter((l) => l.rank === 1), [nfl?.leaders]);

  // Random stat: half the time, prefer a favorite team's player if one is in a top 5.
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
        setDraft(nfl?.favorites ?? []);
        setPickIdx(0);
      }
      if (s === "random" && screen === "random") setRandomSeed(Math.random());
      setListIdx(0);
      setScreen(s);
    },
    [nfl?.favorites, screen],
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
    if (!autoPickerShown.current && nfl && teams.length && nfl.favorites.length === 0) {
      autoPickerShown.current = true;
      open("picker");
    }
  }, [nfl, teams.length, open]);

  const listLength =
    screen === "myteam" ? favGames.length : screen === "scores" ? games.length : screen === "leaders" ? topLeaders.length : 0;

  const onAction = (a: HwAction) => {
    if (a.kind === "preset") {
      if (a.n === 1) open(a.long ? "picker" : "myteam");
      else open(TILES[a.n - 1]);
      return;
    }
    if (a.kind === "back") {
      if (screen === "picker") saveFavorites();
      else setScreen("home");
      return;
    }
    switch (screen) {
      case "home":
        if (a.kind === "move") setHomeIdx((i) => wrap(i + a.dir, TILES.length + 1));
        else if (homeIdx === HOME_TEAMS_BUTTON) open("picker");
        else open(TILES[homeIdx]);
        break;
      case "picker":
        if (a.kind === "move") setPickIdx((i) => wrap(i + a.dir, teams.length + 1));
        else if (pickIdx === teams.length) saveFavorites();
        else if (teams[pickIdx]) toggleDraft(teams[pickIdx].abbr);
        break;
      case "random":
        setRandomSeed(Math.random());
        break;
      default:
        if (a.kind === "move") setListIdx((i) => clamp(i + a.dir, Math.max(1, listLength)));
        else if (screen === "myteam" && favGames.length === 0) open("picker");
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
    <span className="text-amber-400">{nfl.error}</span>
  ) : nfl?.updatedAt ? (
    <span>Updated {new Date(nfl.updatedAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span>
  ) : null;

  if (!nfl) {
    return (
      <Shell>
        <div className="flex-1 flex items-center justify-center text-[32px] text-neutral-400">Loading NFL data…</div>
      </Shell>
    );
  }

  if (screen === "picker") {
    return (
      <Shell>
        <Header
          title="Pick your teams"
          right={
            <button
              onClick={saveFavorites}
              className={`h-[52px] px-6 rounded-xl text-[22px] font-bold text-emerald-300 bg-neutral-900 border-4 ${
                pickIdx === teams.length ? "border-sky-500" : "border-transparent"
              }`}
            >
              {draft.length} selected · Done
            </button>
          }
        />
        <div className="flex-1 grid grid-cols-8 grid-rows-4 gap-2 p-3">
          {teams.map((t, i) => {
            const on = draft.includes(t.abbr);
            return (
              <div key={t.abbr} ref={i === pickIdx ? selectedRef : undefined}>
                <button
                  onClick={() => {
                    setPickIdx(i);
                    toggleDraft(t.abbr);
                  }}
                  className={`w-full h-full rounded-xl bg-neutral-900 flex flex-col items-center justify-center gap-1 border-4 ${
                    i === pickIdx ? "border-sky-500" : on ? "border-emerald-500" : "border-transparent"
                  }`}
                >
                  <TeamLogo team={t} abbr={t.abbr} size={50} />
                  <span className={`text-[18px] font-bold ${on ? "text-emerald-400" : "text-neutral-400"}`}>{t.abbr}</span>
                </button>
              </div>
            );
          })}
        </div>
      </Shell>
    );
  }

  if (screen === "random") {
    return (
      <Shell>
        <Header title="Random stat" right={status} />
        <button onClick={() => setRandomSeed(Math.random())} className="flex-1 flex flex-col items-center justify-center gap-4">
          {randomLeader ? (
            <>
              <span className="text-[30px] text-neutral-400">
                {randomLeader.rank === 1 ? "League leader" : `#${randomLeader.rank} in the league`} · {randomLeader.category}
              </span>
              <div className="flex items-center gap-6">
                <TeamLogo team={teamMap.get(randomLeader.teamAbbr)} abbr={randomLeader.teamAbbr} size={110} />
                <span className="text-[120px] font-bold tabular-nums leading-none">{randomLeader.value}</span>
              </div>
              <span className="text-[40px] font-bold">
                {randomLeader.player} <span className="text-neutral-400">{randomLeader.teamAbbr}</span>
              </span>
              <span className="text-[20px] text-neutral-500">Press the dial or tap for another</span>
            </>
          ) : (
            <span className="text-[30px] text-neutral-400">No stats yet</span>
          )}
        </button>
      </Shell>
    );
  }

  if (screen === "myteam" || screen === "scores") {
    const list = screen === "myteam" ? favGames : games;
    return (
      <Shell>
        <Header
          title={screen === "myteam" ? "My teams" : `Scores${nfl.week ? ` · Week ${nfl.week}` : ""}`}
          right={
            <>
              {list.length > 0 && <span>{`${Math.min(listIdx + 1, list.length)} of ${list.length}`}</span>}
              {status}
            </>
          }
        />
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
          {list.length === 0 ? (
            <button onClick={() => open("picker")} className="m-auto text-[30px] text-neutral-300 text-center">
              {screen === "myteam"
                ? favs.size
                  ? "Your teams aren't playing this week"
                  : "Pick your favorite teams"
                : "No games this week"}
              {!favs.size && screen === "myteam" && (
                <div className="mt-4 text-[22px] text-sky-400">Press the dial or tap to open the team picker</div>
              )}
            </button>
          ) : (
            list.map((g, i) => (
              <div key={g.id} ref={i === listIdx ? selectedRef : undefined}>
                <GameRow game={g} teams={teamMap} selected={i === listIdx} favorite={isFavGame(g)} onClick={() => setListIdx(i)} />
              </div>
            ))
          )}
        </div>
      </Shell>
    );
  }

  if (screen === "leaders") {
    return (
      <Shell>
        <Header title="League leaders" right={status} />
        <div className="flex-1 overflow-y-auto p-3 flex flex-col gap-3">
          {topLeaders.map((l, i) => (
            <div key={l.category} ref={i === listIdx ? selectedRef : undefined}>
              <button
                onClick={() => setListIdx(i)}
                className={`w-full h-[84px] px-5 flex items-center gap-4 rounded-2xl bg-neutral-900 border-4 text-left ${
                  i === listIdx ? "border-sky-500" : favs.has(l.teamAbbr) ? "border-emerald-700" : "border-transparent"
                }`}
              >
                <span className="text-[24px] text-neutral-400 w-[230px] shrink-0">{l.category}</span>
                <TeamLogo team={teamMap.get(l.teamAbbr)} abbr={l.teamAbbr} size={48} />
                <span className="text-[30px] font-bold truncate">{l.player}</span>
                <span className="ml-auto text-[40px] font-bold tabular-nums">{l.value}</span>
              </button>
            </div>
          ))}
        </div>
      </Shell>
    );
  }

  // ---------- home ----------
  const featured = favGames[0] ?? games.find((g) => g.state === "in") ?? games[0];
  const rotLeader = topLeaders.length ? topLeaders[rotate % topLeaders.length] : undefined;
  const tileCls = (i: number) =>
    `rounded-2xl bg-neutral-900 p-4 flex flex-col justify-between text-left border-4 ${
      homeIdx === i ? "border-sky-500" : "border-transparent"
    }`;

  return (
    <Shell>
      <Header
        title={`NFL${nfl.week ? ` · Week ${nfl.week}` : ""}`}
        right={
          <>
            {status}
            <button
              onClick={() => open("picker")}
              className={`h-[52px] px-5 rounded-xl bg-neutral-900 text-[22px] font-bold text-white border-4 ${
                homeIdx === HOME_TEAMS_BUTTON ? "border-sky-500" : "border-transparent"
              }`}
            >
              Teams
            </button>
          </>
        }
      />
      <div className="flex-1 grid grid-cols-4 gap-3 p-3">
        <button className={tileCls(0)} onClick={() => open("myteam")}>
          <span className="text-[20px] text-neutral-400">{favGames.length ? "My team" : "Featured"}</span>
          {featured ? (
            <div className="flex flex-col gap-2">
              {[featured.away, featured.home].map((s) => (
                <div key={s.abbr} className="flex items-center gap-2">
                  <TeamLogo team={teamMap.get(s.abbr)} abbr={s.abbr} size={44} />
                  <span className="text-[30px] font-bold">{s.abbr}</span>
                  {featured.state !== "pre" && <span className="ml-auto text-[36px] font-bold tabular-nums">{s.score}</span>}
                </div>
              ))}
            </div>
          ) : (
            <span className="text-[24px]">No games</span>
          )}
          <span className={`text-[20px] font-semibold ${featured ? stateColor(featured) : ""}`}>
            {featured ? statusText(featured) : ""}
          </span>
        </button>

        <button className={tileCls(1)} onClick={() => open("scores")}>
          <span className="text-[20px] text-neutral-400">Scores</span>
          <div className="flex flex-col gap-1">
            {games.slice(0, 4).map((g) => (
              <span key={g.id} className="text-[22px] font-semibold tabular-nums whitespace-nowrap">
                {g.away.abbr} {g.state === "pre" ? "@" : `${g.away.score}–${g.home.score}`} {g.home.abbr}
              </span>
            ))}
          </div>
          <span className="text-[20px] text-neutral-400">{games.length > 4 ? `+${games.length - 4} more` : ""}</span>
        </button>

        <button className={tileCls(2)} onClick={() => open("leaders")}>
          <span className="text-[20px] text-neutral-400">Leaders</span>
          {rotLeader ? (
            <div className="flex flex-col gap-1">
              <span className="text-[22px]">{rotLeader.category}</span>
              <span className="text-[44px] font-bold tabular-nums leading-tight">{rotLeader.value}</span>
              <span className="text-[22px] font-semibold">
                {rotLeader.player} <span className="text-neutral-400">{rotLeader.teamAbbr}</span>
              </span>
            </div>
          ) : (
            <span className="text-[22px]">Loading</span>
          )}
          <span className="text-[18px] text-neutral-500">Rotates every 20s</span>
        </button>

        <button className={tileCls(3)} onClick={() => open("random")}>
          <span className="text-[20px] text-neutral-400">Random stat</span>
          {randomLeader ? (
            <div className="flex flex-col gap-1">
              <span className="text-[22px]">{randomLeader.category}</span>
              <span className="text-[44px] font-bold tabular-nums leading-tight">{randomLeader.value}</span>
              <span className="text-[22px] font-semibold">
                {randomLeader.player} <span className="text-neutral-400">{randomLeader.teamAbbr}</span>
              </span>
            </div>
          ) : (
            <span className="text-[22px]">Loading</span>
          )}
          <span className="text-[18px] text-neutral-500">#{randomLeader?.rank ?? "–"} in the league</span>
        </button>
      </div>
      <div className="h-[44px] shrink-0 flex items-center justify-center gap-8 text-[18px] text-neutral-500 border-t border-neutral-800">
        <span>Dial: move</span>
        <span>Press: open</span>
        <span>1–4: jump</span>
        <span>Hold 1: teams</span>
      </div>
    </Shell>
  );
};

const Shell: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="w-screen h-screen bg-black text-white flex flex-col overflow-hidden select-none font-sans">{children}</div>
);

export default App;
