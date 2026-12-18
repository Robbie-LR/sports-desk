// Maps the Car Thing's physical controls to app actions.
//
// How input arrives (read from @deskthing/client 0.11.2 source):
//   - The dial is a normal browser `wheel` event (DeskThing calls it "Scroll").
//   - The dial press, back button and the 4 top buttons are `keydown`/`keyup`
//     events, identified by `event.code`.
//   - DeskThing.overrideKeys() stops DeskThing's own default handling for a key,
//     so pressing a top button doesn't also switch apps.
//
// The key codes below (Digit1-4, Enter, Escape, and KeyM for the button above the dial)
// follow DeskThing's Car Thing mapping. Arrow keys also work so the app can be tested in a
// desktop browser.
import { useEffect, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import type { ScrollSpeed } from "../shared/types";
import { alertGate } from "./alertGate";

export type HwAction =
  | { kind: "move"; dir: 1 | -1; step: number } // dial turn. `step` is how many rows to move in a
  // list, with the sign of `dir`. Screens that flip between pages use `dir`, to never skip one.
  | { kind: "select" } // dial press
  | { kind: "back" } // back button
  | { kind: "preset"; n: 1 | 2 | 3 | 4; long: boolean } // top buttons
  | { kind: "m" }; // the button above the dial, pressed briefly

const FOCUS_EVERY_MS = 500;
const LONG_PRESS_MS = 500;
const WHEEL_STEP_GAP_MS = 70; // ignore extra wheel events from one detent
const ALWAYS_OVERRIDE = ["Digit1", "Digit2", "Digit3", "Digit4", "Enter", "wheel"];
const PRESS_LONG = 11; // DeskThing's EventMode.PressLong

// The scroll speed setting. The bigger steps only count while turning quickly: a single
// click always moves one row, so every row can still be reached.
const QUICK_MS = 250; // clicks closer together than this are a quick turn
const QUICK_STEP: Record<ScrollSpeed, number> = { slow: 1, normal: 1, fast: 2, faster: 4 };
const SLOW_PAUSE_MS = 1_000; // on slow, how long the first of two clicks counts

const buttonNumber = (code: string) => Number(code.slice(-1)) as 1 | 2 | 3 | 4; // "Digit4" is 4

// `mButton`: take the button above the dial too. Held, it still does what DeskThing has set for
// it (normally its settings); only a short press is the app's.
export function useHardware(onAction: (a: HwAction) => void, overrideBack: boolean, speed: ScrollSpeed, mButton = false) {
  const handler = useRef(onAction);
  handler.current = onAction;
  const scroll = useRef(speed);
  scroll.current = speed;

  // Buttons and the dial press only reach the page that has the keyboard focus. DeskThing
  // shows the app inside its own page and keeps the focus there, until someone touches the
  // app: buttons then do what DeskThing has set for them (holding one swaps apps). So take
  // the focus, and take it back when DeskThing gets it again.
  useEffect(() => {
    const takeFocus = () => {
      if (!document.hasFocus()) window.focus();
    };
    takeFocus();
    const t = setInterval(takeFocus, FOCUS_EVERY_MS);
    return () => clearInterval(t);
  }, []);

  // Take over the dial, dial press and top buttons for as long as the app is open.
  useEffect(() => {
    DeskThing.overrideKeys(ALWAYS_OVERRIDE);
    return () => DeskThing.restoreKeys(ALWAYS_OVERRIDE);
  }, []);

  // While an alert is up, every control only clears it. See alertGate.ts.
  const [alertUp, setAlertUp] = useState(alertGate.showing);
  useEffect(() => alertGate.subscribe(setAlertUp), []);

  const ownM = useRef(mButton);
  ownM.current = mButton;
  useEffect(() => {
    if (!mButton && !alertUp) return;
    DeskThing.overrideKeys(["KeyM"]);
    return () => DeskThing.restoreKeys(["KeyM"]);
  }, [mButton, alertUp]);

  // Back is only ours when we're off the home screen. On home, DeskThing's
  // default back behavior (leaving the app) still works.
  useEffect(() => {
    if (overrideBack || alertUp) DeskThing.overrideKeys(["Escape"]);
    else DeskThing.restoreKeys(["Escape"]);
  }, [overrideBack, alertUp]);

  useEffect(() => {
    let lastWheel = 0;
    let last: { dir: 1 | -1; at: number } = { dir: 1, at: 0 }; // the previous dial click
    const held: Record<string, ReturnType<typeof setTimeout>> = {}; // top buttons that are down

    const move = (dir: 1 | -1) => {
      const now = Date.now();
      const since = last.dir === dir ? now - last.at : Infinity;
      last = { dir, at: now };
      if (scroll.current === "slow") {
        if (since > SLOW_PAUSE_MS) return; // the first click of two
        last.at = 0;
      }
      handler.current({ kind: "move", dir, step: since < QUICK_MS ? dir * QUICK_STEP[scroll.current] : dir });
    };

    const onWheel = (e: WheelEvent) => {
      const delta = e.deltaY || e.deltaX;
      if (!delta) return;
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheel < WHEEL_STEP_GAP_MS) return;
      lastWheel = now;
      if (alertGate.showing) return alertGate.dismiss();
      move(delta > 0 ? 1 : -1);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (alertGate.showing) {
        // A press that started before the alert came is over too.
        Object.keys(held).forEach((code) => clearTimeout(held[code]));
        Object.keys(held).forEach((code) => delete held[code]);
        return alertGate.dismiss();
      }
      switch (e.code) {
        case "ArrowRight":
        case "ArrowDown":
          move(1);
          break;
        case "ArrowLeft":
        case "ArrowUp":
          move(-1);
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
          preset(e.code);
          break;
        case "KeyM":
          if (!ownM.current) break;
          clearTimeout(held[e.code]);
          held[e.code] = setTimeout(() => {
            delete held[e.code];
            void DeskThing.triggerKey({ id: "KeyM", mode: PRESS_LONG } as any);
          }, LONG_PRESS_MS);
          break;
      }
    };

    // A hold counts as soon as it is long enough, with the button still down, so that the
    // screen shows when to let go. Letting go before that is a short press.
    const preset = (code: string) => {
      clearTimeout(held[code]);
      held[code] = setTimeout(() => {
        delete held[code];
        handler.current({ kind: "preset", n: buttonNumber(code), long: true });
      }, LONG_PRESS_MS);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (held[e.code] === undefined) return;
      clearTimeout(held[e.code]);
      delete held[e.code];
      if (alertGate.showing) return; // held from before the alert: not a press
      if (e.code === "KeyM") handler.current({ kind: "m" });
      else handler.current({ kind: "preset", n: buttonNumber(e.code), long: false });
    };

    const opts = { capture: true, passive: false } as const;
    window.addEventListener("wheel", onWheel, opts);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      Object.keys(held).forEach((code) => clearTimeout(held[code]));
      window.removeEventListener("wheel", onWheel, opts);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, []);
}
