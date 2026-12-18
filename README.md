# Sports Desk

Scores, odds and league leaders for your favorite teams on a Spotify Car Thing, through DeskThing.

- `shared/types.ts`: the data sent from the PC to the Car Thing. Same for every league. `shared/slides.ts` picks the game to show for each favorite team.
- `server/`: the PC side. `feed.ts` keeps one league up to date, `espn.ts` reads ESPN, `schedule.ts` has the ways leagues group their games (by week, with or without bowls, and by day), `index.ts` handles picked teams, settings and what is open, `all.ts` puts the favorites of all leagues together. How often `feed.ts` asks ESPN during games and between them are settings (`settings.ts`).
- `server/leagues/`: one file per league, with everything that is only true for that league. Both college leagues are picked by conference (`group`) and have rankings (`polls`) and names for special games (`note`). Men's college basketball (`ncaam.ts`) shares its stats with the NBA; ESPN's numbers for its conferences don't match its logo files, so those are listed (`logos`). The NHL finds its top players in ESPN's tables instead of its lists (`top`), because of the goalies, and reads its season odds from another address (`pages`). MLB does the same with `top`, and shows the starting pitchers once they are known, or the teams until then (`noStarters`). `tables.ts` has what those two share. In the NHL the starting goalie comes from the scoreboard (`starter`), as the game page doesn't name him.
- Each league's stats say which number is better (`better`), which decides the bars, and some are only for the full screen (`extra`). A leaders list can require a minimum per team game (`minimum`), as QB rating does. `localTv` names a team's local channel when there is no national one.
- `src/`: the screens. They never ask which league they are showing. `Desk.tsx` has the screens of one league, `All.tsx` those of All my teams. `ui.tsx` has the game card and the score rows shared by both, `teamColor.ts` turns team colors into backgrounds and bars, `fit.ts` measures text so it fits.
- Standings (NFL only for now): a league that has them says so in its file in `server/leagues/`. `espn.ts` reads them by division, `feed.ts` refreshes them every 10 minutes and soon after a game ends. `src/standings.tsx` shows one division or a whole conference by seed, and `shared/places.ts` gives each team's place ("2nd") for the line under its record. The button above the dial opens them (`useHardware.ts`): only a short press is the app's, so holding it still opens DeskThing's settings.
- A live game's card puts the quarter before the clock ("2nd 7:49", `LiveStatus` in `ui.tsx`). In football it shows the down in a yellow pill, red inside the 20, with the ball's spot beside it (`DownLine`, from the `down` that `espn.ts` reads from ESPN's situation), and the team with the ball gets a white ring and name tab. On home, the pre-game line gives way to the pill during play.
- Win chance (NFL): `espn.ts` reads ESPN's win probability after the latest play from the scoreboard (`situation.lastPlay.probability`), so it costs no extra request. `feed.ts` marks a change of 10 points or more between polls as a swing for two minutes, and `WinRow` in `src/ui.tsx` draws one bar split in the teams' colors at the top of the stats.
- NFL and college football alerts: `server/alerts.ts` keeps its own watch on each league's live games (the followed ones, or all NFL games, or college games with a Top 25 team, as the settings say), whatever screen is open. Each poll asks ESPN how many plays a game has and reads only the new ones (`plays()` in `espn.ts`); plays from before a game was first seen never alert. `judge()` decides what a play is: a score (only plays ESPN marks as scoring, as the timeout after a touchdown already carries the new score), an interception or lost fumble, a fumble the team kept, or the end of a quarter, the half or the game. It reads both the NFL's play text and college's ("#6 D.Alston", "recovered by TULSA", and the short "X 6 Yd pass from Y" form). Plays wiped out by a penalty don't count. The alert goes to the Car Thing with the look and length from the settings, and `src/Alerts.tsx` shows it over everything: across the top, the whole screen, a card in the bottom left corner, or a strip along the bottom, or the whole screen for touchdowns and turnovers and the top for the rest. While one is up, `src/alertGate.ts` makes every button, the dial and a tap only clear it.
- NHL alerts (1.8.0): the same watcher with `judgeHockey()`, and their own settings (which games, and which moments). Goals (power-play, shorthanded and empty-net goals named so, with scorer and assists), power plays (penalties at one stoppage are counted per team, so offsetting minors give none, and fights, misconducts and penalty shots never do; a penalty is held for one more poll until a later play shows the stoppage is over), and period ends ("End of regulation" when tied after the 3rd, "Final", "Final in OT", "Final in a shootout"). Shootout attempts never alert, and their goals don't change the score: ESPN counts them in the plays' scores, so the final is the tie plus one for the shootout winner.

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

The app's id is `sportsdesk` since 1.7.0. Up to 1.6.5 it was `nfldesk`, from when it was NFL Desk. DeskThing keeps an app's saved data under its id, so a new id is a new app to it: until `sportsdesk` has teams of its own, it copies the teams and settings saved under `nfldesk` once (`server/saved.ts` and `loadPicks` in `server/index.ts`). The old app then has to be uninstalled in DeskThing, or both run. DeskThing shows an app's icon only from `deskthing/icons/<id>.svg`.