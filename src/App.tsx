// Car Thing screen for Sports Desk (800x480): receives the data and shows the league it is
// about. The screens themselves are in Desk.tsx.
import React, { useEffect, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { type DeskState, MSG } from "../shared/types";
import Desk from "./Desk";
import { Shell } from "./ui";

const App: React.FC = () => {
  const [desk, setDesk] = useState<DeskState | null>(null);
  const session = useRef(0);

  useEffect(() => {
    const off = DeskThing.on(MSG.STATE as any, (data: any) => {
      const next = data?.payload as DeskState | undefined;
      // After an update, DeskThing can leave the old copy of the app running on the PC.
      // Both then send data, so only listen to the copy that started last.
      if (!next || !(next.session >= session.current)) return;
      session.current = next.session;
      setDesk(next);
    });
    return () => off();
  }, []);

  // Say that the app was opened, then keep asking until there is something to show: the
  // first message is lost when the PC side is still starting.
  const opened = !!desk;
  const loaded = !!desk?.teams.length;
  useEffect(() => {
    if (loaded) return;
    const ask = () => DeskThing.send({ type: MSG.GET, request: opened ? "state" : "open" } as any);
    ask();
    const t = setInterval(ask, 3_000);
    return () => clearInterval(t);
  }, [opened, loaded]);

  if (!desk?.teams.length) {
    return (
      <Shell>
        <div className="flex-1 flex items-center justify-center text-[30px] text-mute">
          {desk?.error ?? `Loading ${desk?.league.name ?? "sports"} data`}
        </div>
      </Shell>
    );
  }
  // The key makes a different league start fresh, on its home screen.
  return (
    <Desk key={desk.league.key} desk={desk} onFavorites={(favorites) => setDesk((d) => (d ? { ...d, favorites } : d))} />
  );
};

export default App;
