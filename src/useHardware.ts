// Maps the Car Thing's physical controls to app actions.
//
// How input arrives (read from @deskthing/client 0.11.2 source):
//   - The dial is a normal browser `wheel` event (DeskThing calls it "Scroll").
//   - The dial press, back button and the 4 top buttons are `keydown`/`keyup`
//     events, identified by `event.code`.
//   - DeskThing.overrideKeys() stops DeskThing's own default handling for a key,
//     so pressing a top button doesn't also switch apps.
//
// The key codes below (Digit1-4, Enter, Escape) follow DeskThing's Car Thing
// mapping. Arrow keys also work so the app can be tested in a desktop browser.
import { useEffect, useRef } from "react";
import { DeskThing } from "@deskthing/client";

export type HwAction =
  | { kind: "move"; dir: 1 | -1 } // dial turn
  | { kind: "select" } // dial press
  | { kind: "back" } // back button
  | { kind: "preset"; n: 1 | 2 | 3 | 4; long: boolean }; // top buttons

const LONG_PRESS_MS = 600;
const WHEEL_STEP_GAP_MS = 70; // ignore extra wheel events from one detent
const ALWAYS_OVERRIDE = ["Digit1", "Digit2", "Digit3", "Digit4", "Enter", "wheel"];

export function useHardware(onAction: (a: HwAction) => void, overrideBack: boolean) {
  const handler = useRef(onAction);
  handler.current = onAction;

  // Take over the dial, dial press and top buttons for as long as the app is open.
  useEffect(() => {
    DeskThing.overrideKeys(ALWAYS_OVERRIDE);
    return () => DeskThing.restoreKeys(ALWAYS_OVERRIDE);
  }, []);

  // Back is only ours when we're off the home screen. On home, DeskThing's
  // default back behavior (leaving the app) still works.
  useEffect(() => {
    if (overrideBack) DeskThing.overrideKeys(["Escape"]);
    else DeskThing.restoreKeys(["Escape"]);
  }, [overrideBack]);

  useEffect(() => {
    let lastWheel = 0;
    const downAt: Record<string, number> = {};

    const onWheel = (e: WheelEvent) => {
      const delta = e.deltaY || e.deltaX;
      if (!delta) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheel < WHEEL_STEP_GAP_MS) return;
      lastWheel = now;
      handler.current({ kind: "move", dir: delta > 0 ? 1 : -1 });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      switch (e.code) {
        case "ArrowRight":
        case "ArrowDown":
          handler.current({ kind: "move", dir: 1 });
          break;
        case "ArrowLeft":
        case "ArrowUp":
          handler.current({ kind: "move", dir: -1 });
          break;
        case "Enter":
          handler.current({ kind: "select" });
          break;
        case "Escape":
        case "Backspace":
          handler.current({ kind: "back" });
          break;
        case "Digit1":
        case "Digit2":
        case "Digit3":
        case "Digit4":
          downAt[e.code] = Date.now(); // decide short vs long on keyup
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const start = downAt[e.code];
      if (start === undefined) return;
      delete downAt[e.code];
      const n = Number(e.code.slice(-1)) as 1 | 2 | 3 | 4;
      handler.current({ kind: "preset", n, long: Date.now() - start >= LONG_PRESS_MS });
    };

    const opts = { capture: true, passive: false } as const;
    window.addEventListener("wheel", onWheel, opts);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("wheel", onWheel, opts);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, []);
}
