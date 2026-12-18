// Keeps one league's data up to date. Only the league on the screen is running, or for All my
// teams every league with favorites. The others keep their last data, so switching back shows
// it right away.
import type { Game, GameState, LeagueState, HoopsLine, Odds, PowerPlay, StatLine, Team } from "../shared/types";
import * as espn from "./espn";
import type { League } from "./league";

// How often to poll while a game is in progress (`live`) and while none is (`idle`) are settings.
const SOON_POLL_MS = 60_000; // a game starts within 15 minutes, or ESPN couldn't be reached
const LEADERS_EVERY_MS = 30 * 60_000;
const TEAMS_EVERY_MS = 24 * 60 * 60_000;
const MATCHUP_EVERY_MS = 30 * 60_000; // team totals when the game isn't live
const NEXT_GAMES_EVERY_MS = 30 * 60_000;
const SEASON_ODDS_EVERY_MS = 30 * 60_000;
const SEASON_ODDS_RETRY_MS = 5 * 60_000;
const STANDINGS_EVERY_MS = 10 * 60_000; // and when a game has ended
const STANDINGS_RETRY_MS = 2 * 60_000;
const REQUESTS_AT_ONCE = 6;
const SWING_POINTS = 10; // a change in win chance this big between polls is marked
const SWING_MS = 2 * 60_000; // and stays marked this long
const PICKED_PERIOD_MS = 30 * 60_000; // go back to the current week or day after this long without input

const clockText = () => new Date().toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
const plays = (g: Game, abbr: string) => g.home.abbr === abbr || g.away.abbr === abbr;

export class Feed {
  readonly state: LeagueState = {
    periods: [],
    period: null,
    currentPeriod: "",
    updatedText: "",
    teams: [],
    groups: [],
    games: [],
    repeats: {},
    nextGames: [],
    byes: [],
    leaders: [],
  };

  // The same, but always for the current week or day: differs while another one is picked.
  current = this.state;
  updatedAt = 0; // last successful update, 0 before the first one

  private running = false;
  private favoritesOnly = false; // only the favorites' games are on the screen
  private timer: ReturnType<typeof setTimeout> | null = null;
  private loopId = 0; // only the newest poll loop keeps going
  private picked: string | null = null; // null = follow the current week or day
  private lastInput = 0; // when someone last used the screen with a period picked
  private lastLeadersFetch = 0;
  private lastTeamsFetch = 0;
  private teams: Team[] = []; // the league's own, without opponents from elsewhere
  private nextSeasonOdds = 0;
  private nextStandings = 0;
  private finals = -1; // games over in the current period, at the last standings

  // Things ESPN's scoreboard doesn't include, kept by game id between polls.
  private oddsById = new Map<string, { odds?: Odds; closing: boolean }>();
  private matchupById = new Map<string, { stats: StatLine[]; powerPlay?: PowerPlay; hoops?: HoopsLine; state: GameState; at: number }>();
  private laterDays = new Map<string, { games: Game[]; at: number }>(); // by period key
  // The last win chances seen, and the latest big swing with when it came.
  private winById = new Map<string, { away: number; swing?: "away" | "home"; by?: number; at: number }>();

  constructor(
    readonly league: League,
    private favorites: () => string[],
    private changed: () => void, // called when `state` has something new to show
    private rates: () => { live: number; idle: number },
  ) {}

  start(favoritesOnly = false) {
    this.running = true;
    this.favoritesOnly = favoritesOnly;
    this.picked = null;
    this.refreshNow();
  }

  stop() {
    this.running = false;
    this.loopId++; // drops the answer of a request that is still under way
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  // Poll now and carry on from there. Replaces the loop that was running, if any.
  refreshNow() {
    if (!this.running) return;
    if (this.timer) clearTimeout(this.timer);
    void this.loop(++this.loopId);
  }

  // The favorites changed: the standings carry each favorite's playoff race (NFL), so fetch
  // them again now rather than at the next 10-minute refresh. A feed that isn't running
  // fetches them as soon as it starts.
  favoritesChanged() {
    this.nextStandings = 0;
    if (this.running) void this.refreshStandings(null);
  }

  pickPeriod(key: unknown) {
    if (key !== this.state.currentPeriod && !this.state.periods.some((p) => p.key === key)) return;
    this.picked = key === this.state.currentPeriod ? null : (key as string);
    this.lastInput = Date.now();
    this.refreshNow();
  }

  inUse() {
    this.lastInput = Date.now();
  }

  // ---------- odds, team totals and next games ----------

  // The games shown as a full panel: each favorite team's, or with no favorites the one
  // the screen falls back to.
  private followed(games: Game[]): Game[] {
    const favorites = this.favorites();
    if (favorites.length) return games.filter((g) => favorites.some((abbr) => plays(g, abbr)));
    return games.slice(0, 1);
  }

  // Fill in what we already have for these games.
  private applyExtras(games: Game[]) {
    for (const g of games) {
      g.odds = g.odds ?? this.oddsById.get(g.id)?.odds;
      if (g.state === "pre") this.oddsById.set(g.id, { odds: g.odds, closing: false });
      const m = this.matchupById.get(g.id);
      // Season totals from before the game must not pass for the game's own numbers.
      g.stats = m && (m.state === "pre") === (g.state === "pre") ? m.stats : [];
      // Hockey: only while the game is on, as last read.
      if (g.state === "in" && m?.state === "in" && m.powerPlay) g.powerPlay = m.powerPlay;
      if (g.state === "in" && m?.state === "in" && m.hoops) g.hoops = m.hoops;
      if (g.win) this.markSwing(g.id, g.win);
    }
  }

  // A change of 10 points or more since the last poll is a swing, shown for two minutes.
  private markSwing(id: string, win: NonNullable<Game["win"]>) {
    const now = Date.now();
    const last = this.winById.get(id);
    let held = last && last.swing && now - last.at < SWING_MS ? { swing: last.swing, by: last.by, at: last.at } : undefined;
    const change = last ? win.away - last.away : 0;
    if (Math.abs(change) >= SWING_POINTS) held = { swing: change > 0 ? "away" : "home", by: Math.round(Math.abs(change)), at: now };
    this.winById.set(id, { away: win.away, ...held, at: held?.at ?? now });
    if (held) Object.assign(win, { swing: held.swing, by: held.by });
  }

  // Fetch what's missing or old. A failure here only leaves that detail out until the next poll.
  private async fetchExtras(games: Game[], nextGames: Game[]): Promise<void> {
    const attempt = async (what: string, g: Game, job: () => Promise<void>) => {
      try {
        await job();
      } catch (err) {
        console.error(`[Sports Desk] ${this.league.name}: ${what} failed for ${g.away.abbr} @ ${g.home.abbr}:`, err);
      }
    };
    const totals = async () => {
      for (const g of [...this.followed(games), ...nextGames]) {
        const m = this.matchupById.get(g.id);
        if (m && m.state === g.state && g.state !== "in" && Date.now() - m.at < MATCHUP_EVERY_MS) continue;
        await attempt("team totals", g, async () => {
          this.matchupById.set(g.id, { ...(await espn.matchup(this.league, g)), state: g.state, at: Date.now() });
        });
      }
    };
    // Once a game is over, ask one last time for the official closing line.
    const todo = (this.favoritesOnly ? this.followed(games) : games).filter((g) => {
      const known = this.oddsById.get(g.id);
      return g.state !== "pre" && !(known && (known.closing || g.state === "in"));
    });
    const odds = async () => {
      for (let g = todo.shift(); g; g = todo.shift()) {
        const { id, state } = g;
        await attempt("odds", g, async () => {
          const line = await espn.closingOdds(this.league, id);
          this.oddsById.set(id, { odds: line ?? this.oddsById.get(id)?.odds, closing: state === "post" });
        });
      }
    };
    await Promise.all([totals(), ...Array.from({ length: REQUESTS_AT_ONCE }, odds)]);
  }

  // The next game of each favorite that isn't playing today, looked up day by day.
  private async findNextGames(today: Game[], later: string[]): Promise<Game[]> {
    let missing = this.favorites().filter((abbr) => !today.some((g) => plays(g, abbr)));
    const out: Game[] = [];
    for (const key of later) {
      if (!missing.length) break;
      let day = this.laterDays.get(key);
      if (!day || Date.now() - day.at > NEXT_GAMES_EVERY_MS) {
        day = { games: (await espn.scoreboard(this.league, key)).games, at: Date.now() };
        this.laterDays.set(key, day);
      }
      const found = day.games.filter((g) => missing.some((abbr) => plays(g, abbr)));
      out.push(...found);
      missing = missing.filter((abbr) => !found.some((g) => plays(g, abbr)));
    }
    return out;
  }

  // Runs beside the scores, which don't wait for it. If it fails, the last odds stay.
  private async refreshSeasonOdds(season: number): Promise<void> {
    const now = Date.now();
    if (now < this.nextSeasonOdds) return;
    this.nextSeasonOdds = now + SEASON_ODDS_RETRY_MS; // until it has worked, which also stops a second one starting
    try {
      this.state.seasonOdds = { ...(await espn.seasonOdds(this.league, season, this.teams)), updatedText: clockText() };
      this.nextSeasonOdds = now + SEASON_ODDS_EVERY_MS;
      this.changed();
    } catch (err) {
      console.error(`[Sports Desk] ${this.league.name}: season odds failed:`, err);
    }
  }

  // Also beside the scores. Again when a game has ended, and a few minutes later, as ESPN can
  // take a moment to count it.
  // `games`: the scoreboard just read, to notice a game that has ended; null to fetch without it.
  private async refreshStandings(games: Game[] | null): Promise<void> {
    if (!this.league.standings) return;
    const now = Date.now();
    const finals = games ? games.filter((g) => g.state === "post").length : this.finals;
    if (now < this.nextStandings && finals === this.finals) return;
    this.nextStandings = now + STANDINGS_RETRY_MS;
    const ended = finals !== this.finals && this.finals >= 0;
    this.finals = finals;
    try {
      this.state.standings = { ...(await espn.standingsTable(this.league, this.teams, this.favorites())), updatedText: clockText() };
      this.nextStandings = now + (ended ? STANDINGS_RETRY_MS * 2 : STANDINGS_EVERY_MS);
      this.changed();
    } catch (err) {
      console.error(`[Sports Desk] ${this.league.name}: standings failed:`, err);
    }
  }

  // ---------- polling ----------

  // `id` is the poll loop this belongs to. If another loop has taken over by the time ESPN
  // answers (a different week was picked), the answer is dropped.
  private async refresh(id: number): Promise<number> {
    const { state, league } = this;
    const now = Date.now();
    if (this.picked && now - this.lastInput >= PICKED_PERIOD_MS) this.picked = null;
    const picked = this.picked;
    try {
      if (now - this.lastTeamsFetch > TEAMS_EVERY_MS || this.teams.length === 0) {
        const { teams, groups } = await espn.teams(league);
        this.teams = teams;
        state.groups = groups;
        if (!state.teams.length) state.teams = teams;
        this.lastTeamsFetch = now;
      }
      if (now - this.lastLeadersFetch > LEADERS_EVERY_MS) {
        // The scores don't depend on these, so without them carry on.
        try {
          state.leaders = await espn.leaders(league, this.teams);
          this.lastLeadersFetch = now;
        } catch (err) {
          console.error(`[Sports Desk] ${league.name}: leaders failed:`, err);
        }
      }
      const sb = await espn.scoreboard(league, picked ?? undefined);
      if (id !== this.loopId) return 0;
      if (!picked) this.current = state;
      else if (this.current === state) this.current = { ...state };
      this.applyExtras(sb.games);
      state.periods = sb.periods;
      state.period = sb.period;
      if (sb.current !== undefined) state.currentPeriod = sb.current;
      state.games = sb.games;
      state.repeats = sb.repeats;
      state.teams = [...this.teams, ...sb.opponents.filter((o) => !this.teams.some((t) => t.abbr === o.abbr)).map((o) => ({ ...o, extra: true }))];
      // Keep the next games that are already known, so their panels don't disappear meanwhile.
      const atNow = state.period?.key === state.currentPeriod;
      state.nextGames = atNow ? state.nextGames.filter((g) => sb.later.length && !sb.games.some((x) => x.id === g.id)) : [];
      state.byes = sb.byes;
      state.updatedText = clockText();
      this.updatedAt = Date.now();
      state.error = undefined;
      this.changed(); // scores right away, then again with the odds and team totals
      void this.refreshSeasonOdds(sb.season);
      if (!picked) void this.refreshStandings(sb.games);

      let next: Game[] = [];
      try {
        if (atNow) next = await this.findNextGames(sb.games, sb.later);
      } catch (err) {
        next = state.nextGames;
        console.error(`[Sports Desk] ${league.name}: next games failed:`, err);
      }
      if (id !== this.loopId) return 0;
      await this.fetchExtras(sb.games, next);
      if (id !== this.loopId) return 0;
      this.applyExtras(sb.games);
      this.applyExtras(next);
      state.nextGames = next;
      this.changed();

      const { live, idle } = this.rates();
      if (sb.games.some((g) => g.state === "in")) return live;
      if (sb.starts.some((t) => t - now < 15 * 60_000 && t - now > -60 * 60_000)) return Math.min(SOON_POLL_MS, idle);
      // Wake up in time to go back to the current period.
      return picked ? Math.min(idle, Math.max(1_000, this.lastInput + PICKED_PERIOD_MS - Date.now())) : idle;
    } catch (err) {
      if (id !== this.loopId) return 0;
      // Keep showing the last good data, with a note, and retry in a minute.
      state.error = "Couldn't reach ESPN. Retrying.";
      console.error(`[Sports Desk] ${league.name}: refresh failed:`, err);
      this.changed();
      return SOON_POLL_MS;
    }
  }

  private async loop(id: number) {
    const next = await this.refresh(id);
    if (this.running && id === this.loopId) this.timer = setTimeout(() => this.loop(id), next);
  }
}
