// All leagues, in the order they are listed on the Car Thing.
import type { League } from "../league";
import { college } from "./college";
import { mlb } from "./mlb";
import { nba } from "./nba";
import { nfl } from "./nfl";
import { nhl } from "./nhl";

export const LEAGUES: League[] = [nfl, college, nba, nhl, mlb];
