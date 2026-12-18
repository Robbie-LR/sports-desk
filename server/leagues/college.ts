// College football.
import type { League } from "../league";
import { byWeekAndBowls } from "../schedule";
import { footballStats } from "./nfl";

// ESPN's names for bowls begin with the sponsor, e.g. "Union Home Mortgage Gasparilla Bowl".
// These are the parts to keep. One that isn't here is shown in full.
const BOWLS =
  "San Juan|Salute to Veterans|Boca Raton|Gasparilla|Myrtle Beach|Idaho Potato|Puerto Rico|Cure|Independence|New Orleans|" +
  "Armed Forces|Poinsettia|New Mexico|Hawai.i|Pinstripe|Fenway|Duke.s Mayo|Cactus|Military|Holiday|Birmingham|Alamo|Gator|" +
  "Music City|Sun|Las Vegas|Texas|Citrus|First Responder|Arizona|Liberty|Fiesta|Cotton|Peach|Rose|Orange|Sugar";
const BOWL = new RegExp(`\\b(${BOWLS}) Bowl`);
const CONFERENCE = /\b(American|ACC|Big 12|Big Ten|Conference USA|MAC|Mountain West|Pac-12|SEC|Sun Belt) Championship/;
const ROUND = /^College Football Playoff (First Round|Quarterfinal|Semifinal|National Championship)/;

// "College Football Playoff Quarterfinal at the Vrbo Fiesta Bowl" is "CFP quarterfinal, Fiesta Bowl".
// Where there is little room, only the part before the comma is shown.
function note(headline: string): string {
  const bowl = headline.match(BOWL)?.[0];
  const round = headline.match(ROUND)?.[1];
  if (round === "National Championship") return "National championship";
  if (round) return [`CFP ${round.toLowerCase()}`, bowl].filter(Boolean).join(", ");
  const conference = headline.match(CONFERENCE)?.[1].replace("Conference USA", "CUSA").replace("Mountain West", "MWC");
  return conference ? `${conference} championship` : bowl ?? headline;
}

const champion = (market: string, key: string, name: string) => ({ market, key, title: `${name} champion` });
const CONFERENCES = [
  champion("Atlantic Coast Conference Champion", "acc", "ACC"),
  champion("American Athletic Conference Champion", "american", "American"),
  champion("Big 12 Conference Champion", "big12", "Big 12"),
  champion("Big Ten Conference Champion", "bigten", "Big Ten"),
  champion("Conference USA Conference Champion", "cusa", "CUSA"),
  champion("Mid-American Conference Champion", "mac", "MAC"),
  champion("Mountain West Conference Champion", "mwc", "Mountain West"),
  champion("Pac-12 Conference Champion", "pac12", "Pac-12"),
  champion("Southeastern Conference Champion", "sec", "SEC"),
  champion("NCAA(F) - Sun Belt Conference", "sunbelt", "Sun Belt"),
];

export const college: League = {
  key: "college-football",
  sport: "football",
  name: "College football",
  short: "NCAAF",
  logo: "/redesign/assets/img/icons/NCAASports_Football.png",
  schedule: byWeekAndBowls,
  group: { id: "80", darkLogos: ["12"] }, // the top division (FBS); Conference USA's logo is dark blue
  // Its own lists don't agree on these two.
  rename: { AFA: "AF", BUF: "BUFF" },
  polls: [
    { type: "cfp", title: "CFP rankings" }, // from early November
    { type: "ap", title: "AP Top 25" },
  ],
  note,
  standings: { playoffSpots: 0, top25: true, pollOnly: true },
  situation: (s) => s.downDistanceText ?? "",
  seasonStats: "team",
  stats: footballStats,
  leaders: [
    { name: "passingYards", title: "Passing yards" },
    { name: "rushingYards", title: "Rushing yards" },
    { name: "receivingYards", title: "Receiving yards" },
    { name: "totalTackles", title: "Total tackles" },
    { name: "sacks", title: "Sacks", format: ({ value }) => String(value) }, // ESPN's text rounds 15.5 to 16
    { name: "interceptions", title: "Interceptions" },
    { name: "passingTouchdowns", title: "Passing TDs" },
    // The NCAA's minimum: 15 passes per team game.
    { name: "quarterbackRating", title: "QB rating", format: ({ value }) => value.toFixed(1), minimum: { stat: "passing.passingAttempts", perGame: 15 } },
    { name: "rushingTouchdowns", title: "Rushing TDs" },
    { name: "receptions", title: "Receptions" },
    { name: "receivingTouchdowns", title: "Receiving TDs" },
    { name: "kickoffYards", title: "Kickoff yards" },
  ],
  odds: {
    // ESPN adds and drops these during the season: the conferences and the Heisman until early
    // December, the rounds once the playoff teams are known.
    lists: [
      { market: "National Championship Winner", key: "title", title: "National title" },
      { market: "NCAA(F) - Playoff - To reach the Championship Game", key: "final", title: "Reach the final", manyWin: true },
      { market: "NCAA(F) - Playoff - To reach the Semifinals", key: "semis", title: "Reach the semifinals", manyWin: true },
      { market: "NCAA(F) - Heisman Trophy", key: "heisman", title: "Heisman Trophy" },
      ...CONFERENCES,
    ],
    columns: [
      { title: "Conference", kind: "open", lists: CONFERENCES.map((c) => c.key) },
      { title: "Semifinals", kind: "open", lists: ["semis"] },
      { title: "Final", kind: "open", lists: ["final"] },
      { title: "National title", kind: "title", lists: ["title"] },
    ],
  },
};
