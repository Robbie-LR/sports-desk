# Sports Desk

Scores, odds and league leaders for your favorite teams on a Spotify Car Thing, through DeskThing.

- `shared/types.ts`: the data sent from the PC to the Car Thing. Same for every league. `shared/slides.ts` picks the game to show for each favorite team.
- `server/`: the PC side. `feed.ts` keeps one league up to date, `espn.ts` reads ESPN, `schedule.ts` has the ways leagues group their games (by week, with or without bowls, and by day), `index.ts` handles picked teams, settings and what is open, `all.ts` puts the favorites of all leagues together.
- `server/leagues/`: one file per league, with everything that is only true for that league. Both college leagues are picked by conference (`group`) and have rankings (`polls`) and names for special games (`note`). Men's college basketball (`ncaam.ts`) shares its stats with the NBA; ESPN's numbers for its conferences don't match its logo files, so those are listed (`logos`). The NHL finds its top players in ESPN's tables instead of its lists (`top`), because of the goalies, and reads its season odds from another address (`pages`). MLB does the same with `top`, and shows the starting pitchers once they are known, or the teams until then (`noStarters`). `tables.ts` has what those two share.
- `src/`: the screens. They never ask which league they are showing. `Desk.tsx` has the screens of one league, `All.tsx` those of All my teams.

## Adding a league

1. Copy the file in `server/leagues/` that is most like it and fill in ESPN's names.
2. Add it to the list in `server/leagues/index.ts`.

It then shows up in the list of leagues and in the settings.

## Building

`npm install`, then `npm run build`. The result is in `dist/`.

The app's id is still `nfldesk`, from when it was NFL Desk. DeskThing keeps the picked teams under that id, so don't change it.