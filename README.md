# Sports Desk

Scores, odds and league leaders for your favorite teams on a Spotify Car Thing, through DeskThing.

- `shared/types.ts`: the data sent from the PC to the Car Thing. Same for every league.
- `server/`: the PC side. `feed.ts` keeps one league up to date, `espn.ts` reads ESPN, `schedule.ts` has the two ways leagues group their games (by week, by day), `index.ts` handles picked teams, settings and the open league.
- `server/leagues/`: one file per league, with everything that is only true for that league.
- `src/`: the screens. They never ask which league they are showing.

## Adding a league

1. Copy the file in `server/leagues/` that is most like it and fill in ESPN's names.
2. Add it to the list in `server/leagues/index.ts`.

It then shows up in the list of leagues and in the settings.

## Building

`npm install`, then `npm run build`. The result is in `dist/`.

The app's id is still `nfldesk`, from when it was NFL Desk. DeskThing keeps the picked teams under that id, so don't change it.