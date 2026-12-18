// "All my teams": the favorites of every league on one screen. It is opened like a league, but
// has no data of its own: it picks the favorites' games out of the leagues' feeds.
import { placesOf } from "../shared/places";
import { slidesOf } from "../shared/slides";
import type { AllState, Game, LeagueInfo, MyGame, Team } from "../shared/types";
import type { Feed } from "./feed";

export const ALL = "all";
export const ALL_NAME = "All my teams";

export const allInfo: LeagueInfo = {
  key: ALL,
  name: ALL_NAME,
  short: ALL_NAME,
  logo: "", // the screen draws a star
  pickTitle: "",
  nowText: "",
  emptyText: "",
  pickerColumns: 1,
  national: false,
};

const DAY_MS = 24 * 3_600_000;

// The leagues write the start of a game in their own way, such as only the time in the NBA,
// where all games are on the same day. Side by side they need the same: the time today, then
// the weekday, and the date if it is more than six days away.
function startTexts(g: Game, now: number): Pick<Game, "brief" | "when"> {
  if (g.state !== "pre" || !g.start) return g;
  const d = new Date(g.start);
  const far = g.start - now > 6 * DAY_MS;
  const day = far ? `${d.getMonth() + 1}/${d.getDate()}` : d.toLocaleDateString("en-US", { weekday: "short" });
  const today = d.toDateString() === new Date(now).toDateString();
  return { brief: today ? g.time.split(" ")[0] : day, when: `${day} ${g.time}` };
}

// Live games first, then the ones closest to now: tonight's before last night's result, and
// both before Sunday's. Teams that aren't playing come last.
const distance = ({ game }: MyGame, now: number) => (!game ? Infinity : game.state === "in" ? -1 : Math.abs(game.start - now));

export function allTeams(
  feeds: Feed[], // of the leagues with favorites
  picks: Record<string, string[]>,
  now = Date.now(),
): Pick<AllState, "mine" | "teams" | "places" | "standingsIn" | "updatedText" | "loading" | "error"> {
  const mine: MyGame[] = [];
  const teams: Record<string, Team[]> = {};
  const places: Record<string, Record<string, string>> = {};
  const standingsIn: string[] = [];
  for (const { league, current: state, state: full, updatedAt } of feeds) {
    if (league.standings) standingsIn.push(league.key);
    if (full.standings) places[league.key] = placesOf(full.standings); // for the current week
    if (!updatedAt) continue; // still loading
    const favorites = (picks[league.key] ?? []).filter((abbr) => state.teams.some((t) => t.abbr === abbr));
    if (!favorites.length) continue;
    for (const s of slidesOf(state, favorites)) {
      if (s.game) mine.push({ league: league.key, next: s.next, game: { ...s.game, ...startTexts(s.game, now) } });
      // The other teams on bye are only of interest in the league itself.
      else mine.push({ league: league.key, bye: s.bye, off: s.off?.filter((t) => favorites.includes(t.abbr)) });
    }
    const shown = new Set(mine.flatMap((m) => (m.league === league.key && m.game ? [m.game.home.abbr, m.game.away.abbr] : [])));
    teams[league.key] = state.teams.filter((t) => shown.has(t.abbr));
  }
  mine.sort((a, b) => {
    const [x, y] = [distance(a, now), distance(b, now)];
    return x === y ? 0 : x - y;
  });
  const latest = [...feeds].sort((a, b) => b.updatedAt - a.updatedAt)[0];
  return {
    mine,
    teams,
    places,
    standingsIn,
    updatedText: latest?.state.updatedText ?? "",
    loading: feeds.some((f) => !f.updatedAt && !f.state.error),
    error: feeds.find((f) => f.state.error)?.state.error,
  };
}
