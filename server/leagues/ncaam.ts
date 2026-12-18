// Men's college basketball.
import type { League } from "../league";
import { byDay } from "../schedule";
import { basketballLeaders, basketballStats } from "./nba";

// ---------- names of special games ----------

// "Sweet 16", "Final Four" and so on stay as they are.
const roundName = (round: string) => (/^(Sweet|Elite|First Four|Final Four)/.test(round) ? round : round.toLowerCase().replace(/finals$/, "final"));

// ESPN's names for the conference tournaments, some with a sponsor in front: "T. Rowe Price
// ACC Tournament - Semifinal".
const TOURNAMENTS =
  "ACC|America East|American|ASUN|Atlantic 10|Big 12|Big East|Big Sky|Big South|Big Ten|Big West|CAA|CUSA|Horizon|Ivy|MAAC|MAC|MEAC|" +
  "Metro|Mountain West|MVC|Northeast|OVC|Pac-12|Patriot|SEC|SoCon|Southland|Summit|Sun Belt|SWAC|UAC|WAC|West Coast";
const TOURNAMENT = new RegExp(`(?:^| )(${TOURNAMENTS})(?: Conference| League)? (?:Tournament|Championship|Playoffs)(?: pres.*)? - (.+)$`);
const SHORTER: Record<string, string> = { "Atlantic 10": "A10", "Mountain West": "MWC", Northeast: "NEC", "West Coast": "WCC" };

// The early-season events have their sponsor's name in front or at the end. One that isn't
// here is shown in full, as far as it fits.
const SPONSOR =
  /^(20\d\d MGM Springfield|AutoNation|Desert Diamond|Edward Jones|GEICO|Marriott Bonvoy|Mizzen\+Main|Old Dominion Freight Line|Prinx Tires|Rocket Money|Shriners Children's|Skyline Chili|Skyscanner|Southwest|State Farm|Terry's Chocolate|Toyota|U\.S\. Virgin Islands|US ?LBM|The(?= Bad Boy)) | pres(ented|\.) by.*/g;
const PLACE: Record<string, string> = { Third: "3rd", Fifth: "5th", Seventh: "7th" };

// What comes after a comma is only shown where there is room.
function note(headline: string): string {
  const national = headline.match(/^NCAA Men's Basketball Championship - (?:(\w+) Region - )?(.+)$/);
  if (national) {
    const [, region, round] = national;
    const name = /^\d/.test(round) ? `NCAA ${roundName(round)}` : round === "National Championship" ? "National championship" : roundName(round);
    return [name, region].filter(Boolean).join(", ");
  }
  const other = headline.match(/^(?:College Basketball )?(NIT|Crown) - (.+)$/) ?? headline.match(TOURNAMENT);
  if (other) return `${SHORTER[other[1]] ?? other[1]} ${roundName(other[2])}`;

  const [event, ...rest] = headline.replace(SPONSOR, "").replace(/^Basketball (?=Hall of Fame)/, "").split(" - ");
  const part = rest
    .join(" ")
    .replace(/(\w+) Place( Game)?$/, (_, n) => `${PLACE[n] ?? n} place`)
    .replace(/(Championship|Bracket Final)( Game)?$/, "final")
    .replace(/Consolation( Game)?$/, "consolation")
    .replace("Campus Game", ""); // an ordinary home game
  return [event, part].filter(Boolean).join(", ");
}

// ---------- season odds ----------

// The winner of the conference's regular season, not of its tournament.
const season = (market: string, key: string, name: string) => ({ market, key, title: `${name} reg. season` });
const CONFERENCES = [
  season("Atlantic Coast Conference Winner", "acc", "ACC"),
  season("Big 12 Conference Winner", "big12", "Big 12"),
  season("Big East Conference Winner", "bigeast", "Big East"),
  season("Big Ten Conference Winner", "bigten", "Big Ten"),
  season("Southeastern Conference Winner", "sec", "SEC"),
  season("NCAA(B) - Atlantic 10 Conference Winner (reg. season)", "a10", "A10"),
  season("American Athletic Conference Winner", "american", "American"),
  season("Conference USA Winner", "cusa", "CUSA"),
  season("Mid-American Conference Winner", "mac", "MAC"),
  season("Missouri Valley Conference Winner", "mvc", "MVC"),
  season("Mountain West Conference Winner", "mwc", "MWC"),
  season("NCAA(B) - West Coast Conference - Winner (reg.season)", "wcc", "WCC"),
];

export const ncaam: League = {
  key: "mens-college-basketball",
  sport: "basketball",
  name: "College basketball",
  short: "NCAAM",
  logo: "/redesign/assets/img/icons/NCAASports_MensBasketball.png",
  schedule: byDay,
  group: {
    id: "50", // the top division
    // ESPN has no logo for the CAA, Horizon, Metro, Summit and UAC.
    logos: {
      "1": "500/america_east",
      "2": "500-dark/1", // ACC
      "3": "500/atlantic_10",
      "4": "500/big_east",
      "5": "500/big_sky",
      "6": "500-dark/40", // Big South
      "7": "500-dark/5", // Big Ten
      "8": "500-dark/4", // Big 12
      "9": "500/big_west",
      "11": "500/conference_usa",
      "12": "500/ivy",
      "14": "500-dark/15", // MAC
      "16": "500/meac",
      "18": "500-dark/21", // Missouri Valley
      "19": "500-dark/25", // Northeast
      "20": "500/ohio_valley",
      "21": "500-dark/9", // Pac-12
      "22": "500-dark/27", // Patriot
      "23": "500-dark/8", // SEC
      "24": "500-dark/southern",
      "25": "500-dark/southland",
      "26": "500-dark/31", // SWAC
      "27": "500/sun_belt",
      "29": "500/west_coast",
      "44": "500-dark/17", // Mountain West
      "46": "500/atlantic_sun",
      "62": "500-dark/151", // American
    },
    darkLogos: ["3", "4", "9", "11", "12"],
  },
  // In the national tournament ESPN gives the teams' seeds in place of their ranking.
  polls: [
    { type: "ap", title: "AP Top 25" },
    { type: "usa", title: "Coaches Poll" },
  ],
  tv: (names) => names.split("/")[0], // "TBS/truTV/HBO Max"
  standings: { playoffSpots: 0, top25: true }, // by conference, and the AP Top 25
  note,
  seasonStats: "game",
  stats: basketballStats,
  leaders: basketballLeaders,
  odds: {
    // ESPN adds the conferences one by one in the fall.
    lists: [
      { market: "National Championship Winner", key: "title", title: "National title" },
      { market: "NCAA(B) - To Make The Final 4", key: "final4", title: "Final Four", manyWin: true },
      { market: "NCAA(M) - Wooden Award", key: "wooden", title: "Wooden Award" },
      ...CONFERENCES,
    ],
    columns: [
      { title: "Conference", kind: "open", lists: CONFERENCES.map((c) => c.key) },
      { title: "Final Four", kind: "open", lists: ["final4"] },
      { title: "National title", kind: "title", lists: ["title"] },
    ],
  },
};
