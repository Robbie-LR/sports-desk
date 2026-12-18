// Turns a team's brand color into a dark gradient that white text stays readable on.
// Brand colors vary a lot (Saints gold, Raiders black), so only the hue is kept:
// brightness is lowered until white text reaches a 7:1 contrast.

type Rgb = [number, number, number]; // 0-1 each

const parse = (hex: string): Rgb => {
  const h = /^[0-9a-f]{6}$/i.test(hex) ? hex : "444444";
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
};

const toHsl = ([r, g, b]: Rgb): Rgb => {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
};

const fromHsl = ([h, s, l]: Rgb): Rgb => {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0), f(8), f(4)];
};

const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const css = (c: Rgb) => `rgb(${c.map((v) => Math.round(v * 255)).join(",")})`;

// vivid: closer to the team's real color, for the soft blend on the game card.
export type TeamShades = { bright: string; deep: string; gradient: string; vivid: string };

const contrast = (c: Rgb) => 1.05 / (luminance(c) + 0.05);

// Darkens the color until white text on it reaches a 7:1 contrast.
const toShades = ([h, s, light]: Rgb): TeamShades => {
  let l = Math.min(0.36, light);
  if (s >= 0.15) l = Math.min(0.33, l);
  while (l > 0.08 && contrast(fromHsl([h, s, l])) < 7) l -= 0.01;
  const bright = css(fromHsl([h, s, l]));
  const deep = css(fromHsl([h, s * 0.9, l * 0.42]));
  // The vivid shade is the team's own color, only darkened if white text on it would fall
  // under 4.5:1. The blend darkens it further toward the bottom.
  let v = light;
  while (v > 0.08 && contrast(fromHsl([h, s, v])) < 4.5) v -= 0.01;
  return { bright, deep, gradient: `linear-gradient(160deg, ${bright} 0%, ${deep} 100%)`, vivid: css(fromHsl([h, s, v])) };
};

const cache = new Map<string, TeamShades>();
export const teamShades = (color = "444444", alt = ""): TeamShades => {
  const key = `${color}/${alt}`;
  const hit = cache.get(key);
  if (hit) return hit;

  let [h, s, l] = toHsl(parse(color));
  // Black or grey primary (Raiders, Steelers): use the second color's hue if it has one.
  if (s < 0.15 || l < 0.05) {
    const [h2, s2] = toHsl(parse(alt));
    [h, s, l] = s2 >= 0.15 ? [h2, s2, 0.33] : [0.6, 0.06, 0.28];
  }
  s = Math.min(s, 0.85);
  // Navy stays navy, but never blends into the background.
  const shades = toShades([h, s, Math.max(0.2, l)]);
  cache.set(key, shades);
  return shades;
};

// The color as it is, so black stays black and silver stays silver. Only used next to
// another team's color, where the difference between the two is the point.
const trueShades = (color = "444444"): TeamShades => {
  const [h, s, l] = toHsl(parse(color));
  return toShades([h, Math.min(s, 0.85), Math.max(0.08, l)]);
};

// How different two colors look, measured in the CIELAB color space.
const toLab = (c: Rgb): Rgb => {
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const parseCss = (s: string) => (s.match(/\d+/g) ?? []).map((v) => Number(v) / 255) as Rgb;
// CIEDE2000, which weighs hue the way the eye does: the plain distance in Lab puts the Chiefs'
// red and the 49ers' darker red further apart than the Red Wings' red and the Flyers' orange.
const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const de2000 = ([L1, a1, b1]: Rgb, [L2, a2, b2]: Rgb) => {
  const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const hue = (b: number, a: number) => (a === 0 && b === 0 ? 0 : (deg(Math.atan2(b, a)) + 360) % 360);
  const h1p = hue(b1, a1p);
  const h2p = hue(b2, a2p);
  let dhp = 0;
  if (C1p * C2p) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360;
    else if (dhp < -180) dhp += 360;
  }
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp = h1p + h2p;
  if (C1p * C2p) hbp = Math.abs(h1p - h2p) <= 180 ? hbp / 2 : hbp < 360 ? (hbp + 360) / 2 : (hbp - 360) / 2;
  const T = 1 - 0.17 * Math.cos(rad(hbp - 30)) + 0.24 * Math.cos(rad(2 * hbp)) + 0.32 * Math.cos(rad(3 * hbp + 6)) - 0.2 * Math.cos(rad(4 * hbp - 63));
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const RC = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const SL = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const SC = 1 + 0.045 * Cbp;
  const SH = 1 + 0.015 * Cbp * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;
  return Math.sqrt((dLp / SL) ** 2 + (dCp / SC) ** 2 + (dHp / SH) ** 2 + RT * (dCp / SC) * (dHp / SH));
};
// Measured on the teams' own colors (vivid), as the 7:1 shades bring every color closer.
export const colorDistance = (a: TeamShades, b: TeamShades) => de2000(toLab(parseCss(a.vivid)), toLab(parseCss(b.vivid)));

type Colors = { color?: string; alt?: string };
type Pair = [TeamShades, TeamShades];
// Under this two colors read as the same one: Cincinnati's red and Alabama's crimson (4),
// Bills and Giants blue (4), Bears and Texans navy (10). Red against orange (Red Wings and
// Flyers, 12) is far enough apart, and both teams keep their own, as on Apple Sports.
export const CLASH = 11;

const hasHue = (hex?: string) => !!hex && toHsl(parse(hex))[1] >= 0.15;
const isBlack = (hex?: string) => {
  if (!hex) return false;
  const [, s, l] = toHsl(parse(hex));
  return l < 0.12 && (s < 0.15 || l < 0.05);
};
// A team's color on the game card. A black team with no other color (Raiders, Nets) is black
// there, not the dark grey it is elsewhere, where it has to show on the dark background.
const cardShades = (t: Colors): TeamShades => (isBlack(t.color) && !hasHue(t.alt) ? trueShades(t.color) : teamShades(t.color, t.alt));

// The two colors behind a game. If the teams' colors look like one, the away team switches to
// its other color, so the home team keeps its own; only if that doesn't help does the home team
// switch. The main color is among the others too: black teams (Steelers, Cincinnati) normally
// show their second color, and black is then their other one.
const widest = (options: Pair[]) => options.reduce((best, o) => (colorDistance(...o) > colorDistance(...best) ? o : best));
export const matchupPair = (away: Colors = {}, home: Colors = {}): Pair => {
  const [a, h] = [cardShades(away), cardShades(home)];
  if (colorDistance(a, h) >= CLASH) return [a, h];
  const others = (t: Colors) => [t.alt, t.color].filter(Boolean).map((c) => trueShades(c));
  const awaySwitches = others(away).map((o): Pair => [o, h]);
  if (awaySwitches.length) {
    const best = widest(awaySwitches);
    if (colorDistance(...best) >= CLASH) return best;
  }
  return widest([[a, h], ...awaySwitches, ...others(home).map((o): Pair => [a, o])]);
};
// Both teams' colors side by side, used behind every game: away on the left and home on
// the right, like the rest of the panel. It darkens toward the bottom, where the stats are.
export const blendShades = ([away, home]: [TeamShades, TeamShades]): { deep: string; gradient: string } => ({
  deep: `linear-gradient(90deg, ${away.deep} 15%, ${home.deep} 80%)`,
  gradient:
    "linear-gradient(180deg, rgba(0,0,0,0) 35%, rgba(0,0,0,0.5) 100%), " +
    `linear-gradient(100deg, ${away.bright} 15%, ${home.bright} 85%)`,
});

// The top of a game card: the away team's color on the left, the home team's on the right,
// meeting on a slant.
export const splitBackground = ([away, home]: [TeamShades, TeamShades]) =>
  `linear-gradient(105deg, ${away.bright} 0%, ${away.bright} 49.8%, ${home.bright} 50.2%, ${home.bright} 100%)`;

// A lighter version of a color, for bars and stripes on the dark card, where the team's own
// dark shade wouldn't show. Grey stays grey.
const lighter = new Map<string, string>();
export const barColor = (shades: TeamShades): string => {
  const hit = lighter.get(shades.bright);
  if (hit) return hit;
  const [h, s] = toHsl(parseCss(shades.bright));
  const color = s < 0.15 ? css(fromHsl([h, s, 0.72])) : css(fromHsl([h, Math.min(0.9, Math.max(0.6, s)), 0.6]));
  lighter.set(shades.bright, color);
  return color;
};
// The other way: a soft blend, for the whole game card. Each team's color holds on its own
// third, then flows into the other across the middle third, eased so there is no visible
// start or end. The colors in between are mixed as light mixes (in linear light), which keeps
// them clear: mixed as plain numbers, red and blue meet in a muddy grey. On top: a little
// lighter at the top and darker toward the bottom, darker sides, and below the teams (band,
// in px) the colors fade into the dark of the card, where the stats are.
const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toScreen = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const CARD = "29,34,44"; // bg-card
export const blendBackground = ([away, home]: [TeamShades, TeamShades], band: number) => {
  const [a, b] = [away, home].map((s) => parseCss(s.vivid).map(toLinear));
  const stops = Array.from({ length: 11 }, (_, i) => {
    const x = i / 10;
    const t = x * x * (3 - 2 * x);
    const mixed = a.map((v, k) => toScreen(v + (b[k] - v) * t)) as Rgb;
    return `${css(mixed)} ${(22 + 56 * x).toFixed(1)}%`;
  });
  return [
    `linear-gradient(180deg, rgba(${CARD},0) ${Math.round(band * 0.5)}px, rgba(${CARD},0.32) ${band}px, rgba(${CARD},1) ${band + 80}px)`,
    "linear-gradient(90deg, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0) 18%, rgba(0,0,0,0) 82%, rgba(0,0,0,0.22) 100%)",
    // A little lighter at the top, then darker toward the bottom of the teams.
    `linear-gradient(180deg, rgba(255,255,255,0.07) 0px, rgba(255,255,255,0) ${Math.round(band * 0.3)}px, rgba(0,0,0,0) ${Math.round(band * 0.4)}px, rgba(0,0,0,0.25) ${band}px)`,
    `linear-gradient(90deg, ${stops.join(", ")})`,
  ].join(", ");
};