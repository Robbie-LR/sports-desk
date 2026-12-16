// What DeskThing has saved for this app, read from its file. This is only to look: all
// saving goes through DeskThing. Asking DeskThing isn't enough, because it doesn't answer at
// all when nothing is saved, which looks the same as when it is busy.
import { readFileSync } from "node:fs";

// This file runs from <DeskThing's data>/apps/nfldesk/server. The app still has the id it
// had as NFL Desk, so updating keeps the picked teams.
const FILE = new URL("../../../data/nfldesk.json", import.meta.url);

// Null if the file can't be read right now, such as while it is being written.
export function readSaved(): { data?: any; settings?: any } | null {
  try {
    return JSON.parse(readFileSync(FILE, "utf8")) ?? {};
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "ENOENT" ? {} : null; // no file yet: a new install
  }
}
