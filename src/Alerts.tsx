// NFL alerts over whatever is on the screen: a score, a turnover, a fumble or a quarter's end.
// They come from server/alerts.ts. One at a time, each for as long as the settings say, or until
// a button, the dial or a tap on it clears it. Four looks, picked in the settings:
//   banner: across the top, 168px high (the dial is beside it, so it stops 48px short)
//   full:   the whole screen
//   corner: a card at the bottom left, clear of the dial
//   strip:  along the bottom edge, below the dial
// "mixed" is the whole screen for touchdowns and turnovers and a banner for the rest.
//
// Sizes are in pixels and there is no flex `gap` or `inset`: the Car Thing's Chromium 69 has neither.
import React, { useCallback, useEffect, useRef, useState } from "react";
import { DeskThing } from "@deskthing/client";
import { type Alert, MSG } from "../shared/types";
import { alertGate } from "./alertGate";
import { fitSize, textWidth } from "./fit";
import { teamShades } from "./teamColor";
import { TeamLogo } from "./ui";

const MAX_WAITING = 6; // more at once than this and the oldest are dropped
const NEUTRAL = "linear-gradient(160deg, #3a3d44 0%, #1f2126 100%)";

type Look = "banner" | "full" | "corner" | "strip";

export const AlertLayer: React.FC = () => {
  const [queue, setQueue] = useState<Alert[]>([]);
  const session = useRef(0);

  useEffect(() => {
    const off = DeskThing.on(MSG.ALERT as any, (data: any) => {
      const a = data?.payload as Alert | undefined;
      // Only the newest copy of the PC side, as for the scores (see App.tsx).
      if (!a || !(a.session >= session.current)) return;
      session.current = a.session;
      setQueue((q) => (q.some((x) => x.id === a.id) ? q : [...q, a].slice(-MAX_WAITING)));
    });
    return () => off();
  }, []);

  const now = queue[0];
  const next = useCallback(() => setQueue((q) => q.slice(1)), []);

  useEffect(() => {
    if (!now) return;
    const t = setTimeout(next, now.seconds * 1000);
    return () => clearTimeout(t);
  }, [now, next]);

  useEffect(() => {
    alertGate.set(!!now, next);
  }, [now, next]);
  useEffect(() => () => alertGate.set(false, () => {}), []);

  if (!now) return null;
  const look: Look = now.style === "mixed" ? (now.big ? "full" : "banner") : now.style;
  return <AlertView key={now.id} alert={now} look={look} onDone={next} />;
};

const scoreText = (a: Alert) => `${a.away.abbr} ${a.away.score} – ${a.home.score} ${a.home.abbr}`;

// How wide Logos is.
const logosWidth = (alert: Alert, size: number) => (alert.team ? size : Math.round(size * 0.66) * 2 + Math.round(size * 0.08));

// A text at the largest size up to `max` that fits, but not under `min`: past that it is cut short.
const fitDown = (text: string, room: number, max: number, min: number) => Math.max(min, fitSize(text, room, max));

// The scoring team's logo, or at a quarter's end both teams'.
const Logos: React.FC<{ alert: Alert; size: number }> = ({ alert, size }) =>
  alert.team ? (
    <TeamLogo team={alert.team} abbr={alert.team.abbr} size={size} />
  ) : (
    <div className="shrink-0 flex items-center">
      <TeamLogo team={alert.away.team} abbr={alert.away.abbr} size={Math.round(size * 0.66)} />
      <div style={{ width: Math.round(size * 0.08) }} />
      <TeamLogo team={alert.home.team} abbr={alert.home.abbr} size={Math.round(size * 0.66)} />
    </div>
  );

const AlertView: React.FC<{ alert: Alert; look: Look; onDone: () => void }> = ({ alert, look, onDone }) => {
  const background = alert.team ? teamShades(alert.team.color, alert.team.alt).gradient : NEUTRAL;
  const tap = (e: React.PointerEvent) => {
    e.stopPropagation();
    onDone();
  };
  const timer = (height: number) => (
    <div className="alert-timer" style={{ position: "absolute", left: 0, bottom: 0, height, background: "rgba(255,255,255,0.75)", animationDuration: `${alert.seconds}s` }} />
  );
  const score = scoreText(alert);
  // Fixed to the screen, over whatever the app shows.
  const common = { background, color: "#fff", position: "fixed" as const, overflow: "hidden" as const, zIndex: 50 };

  if (look === "full") {
    // 800 wide, but the dial covers the right 48px from 40px down to 280px.
    const textRoom = 800 - 40 - 60 - logosWidth(alert, 150) - 28;
    return (
      <div className="fade-in" onPointerDown={tap} style={{ ...common, left: 0, top: 0, width: 800, height: 480 }}>
        <div style={{ position: "absolute", left: 40, top: 70, width: 800 - 40 - 60 }} className="flex items-center">
          <Logos alert={alert} size={150} />
          <div style={{ marginLeft: 28, minWidth: 0 }}>
            <div className="font-bold whitespace-nowrap" style={{ fontSize: fitSize(alert.title, textRoom, 64), lineHeight: 1.1 }}>
              {alert.title}
            </div>
            <div className="whitespace-nowrap overflow-hidden" style={{ fontSize: fitDown(alert.detail, textRoom, 28, 22), opacity: 0.85, marginTop: 6, textOverflow: "ellipsis", maxWidth: textRoom }}>
              {alert.detail}
            </div>
          </div>
        </div>
        <div style={{ position: "absolute", left: 40, top: 300 }} className="flex items-baseline">
          {/* The score shrinks so a long clock ("0:12 · 2nd half") still ends 20px from the edge. */}
          <span className="font-bold whitespace-nowrap" style={{ fontSize: fitSize(score, Math.min(560, 800 - 40 - 24 - 20 - Math.ceil(textWidth(alert.clock, false) * 26)), 72) }}>
            {score}
          </span>
          <span className="whitespace-nowrap" style={{ fontSize: 26, opacity: 0.8, marginLeft: 24 }}>
            {alert.clock}
          </span>
        </div>
        {timer(8)}
      </div>
    );
  }

  if (look === "corner") {
    const room = 420 - 20 - logosWidth(alert, 70) - 16 - 16;
    return (
      <div className="alert-bottom" onPointerDown={tap} style={{ ...common, left: 16, bottom: 16, width: 420, height: 150, borderRadius: 18, boxShadow: "0 0 0 2px rgba(255,255,255,0.5)" }}>
        <div style={{ position: "absolute", left: 20, top: 0, height: 150, width: 420 - 36 }} className="flex items-center">
          <Logos alert={alert} size={70} />
          <div style={{ marginLeft: 16, minWidth: 0 }}>
            <div className="font-bold whitespace-nowrap" style={{ fontSize: fitSize(alert.title, room, 30), lineHeight: "36px" }}>
              {alert.title}
            </div>
            <div className="font-bold whitespace-nowrap" style={{ fontSize: fitSize(score, room, 22) }}>
              {score}
            </div>
            <div style={{ fontSize: 17, opacity: 0.75 }}>{alert.clock || alert.detail}</div>
          </div>
        </div>
        {timer(5)}
      </div>
    );
  }

  if (look === "strip") {
    const titleSize = fitSize(alert.title, 300, 32);
    return (
      <div className="alert-bottom flex items-center" onPointerDown={tap} style={{ ...common, left: 0, bottom: 0, width: 800, height: 84, paddingLeft: 20, paddingRight: 20, boxSizing: "border-box", boxShadow: "inset 0 3px 0 rgba(255,255,255,0.6)" }}>
        <Logos alert={alert} size={56} />
        <span className="font-bold whitespace-nowrap" style={{ fontSize: titleSize, marginLeft: 16 }}>
          {alert.title}
        </span>
        <span className="whitespace-nowrap overflow-hidden flex-1" style={{ fontSize: fitDown(alert.detail, 800 - 40 - logosWidth(alert, 56) - 16 * 3 - Math.ceil(textWidth(alert.title) * titleSize + textWidth(score) * 28), 22, 17), opacity: 0.85, marginLeft: 16, minWidth: 0, textOverflow: "ellipsis" }}>
          {alert.detail}
        </span>
        <span className="font-bold whitespace-nowrap" style={{ fontSize: 28, marginLeft: 16 }}>
          {score}
        </span>
        {timer(4)}
      </div>
    );
  }

  // banner
  const scoreSize = fitSize(score, 230, 34);
  const textRoom = 752 - 26 - logosWidth(alert, 96) - 22 - 240 - 26;
  return (
    <div className="alert-top flex items-center" onPointerDown={tap} style={{ ...common, left: 0, top: 0, width: 752, height: 168, paddingLeft: 26, paddingRight: 26, boxSizing: "border-box", borderBottomRightRadius: 18 }}>
      <Logos alert={alert} size={96} />
      <div style={{ marginLeft: 22, minWidth: 0, width: textRoom }}>
        <div className="font-bold whitespace-nowrap" style={{ fontSize: fitSize(alert.title, textRoom, 42), lineHeight: "48px" }}>
          {alert.title}
        </div>
        <div className="whitespace-nowrap overflow-hidden" style={{ fontSize: fitDown(alert.detail, textRoom, 22, 17), opacity: 0.85, textOverflow: "ellipsis" }}>
          {alert.detail}
        </div>
      </div>
      <div className="text-right" style={{ marginLeft: "auto", width: 240 }}>
        <div className="font-bold whitespace-nowrap" style={{ fontSize: scoreSize }}>
          {score}
        </div>
        <div style={{ fontSize: 21, opacity: 0.8 }}>{alert.clock}</div>
      </div>
      {timer(6)}
    </div>
  );
};
