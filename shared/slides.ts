// Which game to show for each favorite team. Used by the screen for one league, and by the
// PC side for all leagues together.
import type { Game, LeagueState, Team } from "./types";

// Either one team's game (`next` if it isn't in the current week or day), or the teams that
// aren't playing.
export type Slide = { game?: Game; next?: boolean; off?: Team[]; bye?: boolean };

const plays = (g: Game, abbr: string) => g.home.abbr === abbr || g.away.abbr === abbr;

// One panel per favorite team's game, in the order the teams were picked. Two favorites
// playing each other share one panel. If any favorite is off this week, one last panel shows
// every team on bye. With no favorites, show a live game (or the first one).
export function slidesOf(
  { games, nextGames, repeats, byes, teams }: Pick<LeagueState, "games" | "nextGames" | "repeats" | "byes" | "teams">,
  favorites: string[],
): Slide[] {
  if (!favorites.length) return games.length ? [{ game: games[0] }] : [];
  const out: Slide[] = [];
  const off: string[] = [];
  for (const abbr of favorites) {
    const repeat = repeats[abbr]; // it plays more than once
    const now = games.find((g) => (repeat ? g.id === repeat : plays(g, abbr)));
    const game = now ?? nextGames.find((g) => plays(g, abbr));
    if (!game) off.push(abbr);
    else if (!out.some((s) => s.game === game)) out.push({ game, next: !now });
  }
  if (off.length) {
    // ESPN lists no byes in the playoffs, so there it's just the favorites not playing.
    const all = [...byes, ...off.filter((abbr) => !byes.includes(abbr))];
    out.push({ off: all.map((abbr) => teams.find((t) => t.abbr === abbr)).filter((t): t is Team => !!t), bye: byes.length > 0 });
  }
  return out;
}
