# Sports Desk

Scores, odds and league leaders for your favorite teams on a Spotify Car Thing, through DeskThing.

- `shared/types.ts`: the data sent from the PC to the Car Thing. Same for every league. `shared/slides.ts` picks the game to show for each favorite team.
- `server/`: the PC side. `feed.ts` keeps one league up to date, `espn.ts` reads ESPN, `schedule.ts` has the ways leagues group their games (by week, with or without bowls, and by day), `index.ts` handles picked teams, settings and what is open, `all.ts` puts the favorites of all leagues together. How often `feed.ts` asks ESPN during games and between them are settings (`settings.ts`).
- `server/leagues/`: one file per league, with everything that is only true for that league. Both college leagues are picked by conference (`group`) and have rankings (`polls`) and names for special games (`note`). Men's college basketball (`ncaam.ts`) shares its stats with the NBA; ESPN's numbers for its conferences don't match its logo files, so those are listed (`logos`). The NHL finds its top players in ESPN's tables instead of its lists (`top`), because of the goalies, and reads its season odds from another address (`pages`). MLB does the same with `top`, and shows the starting pitchers once they are known, or the teams until then (`noStarters`). `tables.ts` has what those two share. In the NHL the starting goalie comes from the scoreboard (`starter`), as the game page doesn't name him.
- Each league's stats say which number is better (`better`), which decides the bars, and some are only for the full screen (`extra`). A leaders list can require a minimum per team game (`minimum`), as QB rating does. `localTv` names a team's local channel when there is no national one.
- `src/`: the screens. They never ask which league they are showing. `Desk.tsx` has the screens of one league, `All.tsx` those of All my teams. `ui.tsx` has the game card and the score rows shared by both, `teamColor.ts` turns team colors into backgrounds and bars, `fit.ts` measures text so it fits.
- Standings (NFL only for now): a league that has them says so in its file in `server/leagues/`. `espn.ts` reads them by division, `feed.ts` refreshes them every 10 minutes and soon after a game ends. `src/standings.tsx` shows one division or a whole conference by seed, and `shared/places.ts` gives each team's place ("2nd") for the line under its record. The button above the dial opens them (`useHardware.ts`): only a short press is the app's, so holding it still opens DeskThing's settings.

## The Car Thing's browser

The Car Thing runs Chromium 69, so test there, not only in a desktop browser:

- No browser functions newer than Chrome 69, such as `Object.fromEntries` (73), `.at()` (92) or `replaceAll` (85). The build doesn't add them, and a missing one leaves a black screen.
- Don't size things with `h-full` or `flex-1` under a header and expect them to shrink to fit: Chromium 69 lets them run off the bottom. Give such screens a height in pixels (the screen is 800×480), as `standings.tsx` does.
- The dial covers the right 48px of the screen, from 40px to 280px down. `Shell` leaves that space free.

## Adding a league

1. Copy the file in `server/leagues/` that is most like it and fill in ESPN's names.
2. Add it to the list in `server/leagues/index.ts`.

It then shows up in the list of leagues and in the settings.

## Building

`npm install`, then `npm run build`. The result is in `dist/`.

The app's id is still `nfldesk`, from when it was NFL Desk. DeskThing keeps the picked teams under that id, so don't change it.