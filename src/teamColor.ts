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

export type TeamShades = { bright: string; deep: string; gradient: string };

// Darkens the color until white text on it reaches a 7:1 contrast.
const toShades = ([h, s, light]: Rgb): TeamShades => {
  let l = Math.min(0.36, light);
  if (s >= 0.15) l = Math.min(0.33, l);
  while (l > 0.08 && 1.05 / (luminance(fromHsl([h, s, l])) + 0.05) < 7) l -= 0.01;
  const bright = css(fromHsl([h, s, l]));
  const deep = css(fromHsl([h, s * 0.9, l * 0.42]));
  return { bright, deep, gradient: `linear-gradient(160deg, ${bright} 0%, ${deep} 100%)` };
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

// How different two colors look, as the distance between them in the CIELAB color space.
// Under about 10 they read as the same color; red against blue is over 80.
const toLab = (c: Rgb): Rgb => {
  const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)));
  const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const parseCss = (s: string) => (s.match(/\d+/g) ?? []).map((v) => Number(v) / 255) as Rgb;
export const colorDistance = (a: TeamShades, b: TeamShades) => {
  const [p, q] = [toLab(parseCss(a.bright)), toLab(parseCss(b.bright))];
  return Math.sqrt(p.reduce((sum, v, i) => sum + (v - q[i]) ** 2, 0));
};

type Colors = { color?: string; alt?: string };
const TOO_CLOSE = 45;

// The two colors behind a game. If the teams' main colors look too much alike, one team
// switches to its other color, whichever choice gives the biggest difference.
export const matchupPair = (away: Colors = {}, home: Colors = {}): [TeamShades, TeamShades] => {
  const [a, h] = [away, home].map((t) => teamShades(t.color, t.alt));
  if (colorDistance(a, h) >= TOO_CLOSE) return [a, h];
  // The main color is in here too: black teams (Steelers, Raiders) normally show another one.
  const others = (t: Colors) => [t.alt, t.color].filter(Boolean).map((c) => trueShades(c));
  const options: [TeamShades, TeamShades][] = [
    [a, h],
    ...others(away).map((o): [TeamShades, TeamShades] => [o, h]),
    ...others(home).map((o): [TeamShades, TeamShades] => [a, o]),
  ];
  return options.reduce((best, o) => (colorDistance(...o) > colorDistance(...best) ? o : best));
};
// Both teams' colors side by side, used behind every game: away on the left and home on
// the right, like the rest of the panel. It darkens toward the bottom, where the stats are.
export const blendShades = ([away, home]: [TeamShades, TeamShades]): { deep: string; gradient: string } => ({
  deep: `linear-gradient(90deg, ${away.deep} 15%, ${home.deep} 85%)`,
  gradient:
    "linear-gradient(180deg, rgba(0,0,0,0) 35%, rgba(0,0,0,0.5) 100%), " +
    `linear-gradient(100deg, ${away.bright} 15%, ${home.bright} 85%)`,
});
