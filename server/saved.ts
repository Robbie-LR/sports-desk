// What DeskThing has saved for this app, read from its file. This is only to look: all
// saving goes through DeskThing. Asking DeskThing isn't enough, because it doesn't answer at
// all when nothing is saved, which looks the same as when it is busy.
import { readFileSync } from "node:fs";

// This file runs from <DeskThing's data>/apps/sportsdesk/server.
const FILE = new URL("../../../data/sportsdesk.json", import.meta.url);
// Up to 1.6.5 the app had the id it had as NFL Desk, "nfldesk", and DeskThing kept its teams
// and settings under that. A new id is a new app to DeskThing, starting with nothing saved, so
// until this app has teams of its own it takes the old app's, once (see loadPicks in index.ts).
const OLD_FILE = new URL("../../../data/nfldesk.json", import.meta.url);

type Saved = { data?: any; settings?: any; from?: "nfldesk" };

// Null if the file can't be read right now, such as while it is being written. {} if there is
// no file: nothing saved.
function read(file: URL): Saved | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) ?? {};
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? {} : null;
  }
}

const hasTeams = (s: Saved | null) => !!(s?.data?.picks || s?.data?.favorites);
const hasSettings = (s: Saved | null) => !!s?.settings && Object.keys(s.settings).length > 0;

// This app's saved data, or, while it has no teams yet, the old nfldesk app's, marked `from`.
export function readSaved(): Saved | null {
  const mine = read(FILE);
  if (!mine || hasTeams(mine)) return mine;
  const old = read(OLD_FILE);
  if (!hasTeams(old)) return mine;
  return { data: old!.data, settings: hasSettings(mine) ? mine.settings : old!.settings, from: "nfldesk" };
}
