// Finds top players in the tables of players on ESPN's game page, for leagues where ESPN's own
// list of leaders isn't enough.

// ESPN lists a player's numbers in the order of the table's labels.
export type Row = { player: string; text: (label: string) => string; num: (label: string) => number };
export const rowsOf = (tables: any[], names: string[]): Row[] =>
  tables
    .filter((t) => names.includes(t.name ?? t.type))
    .flatMap((t) =>
      (t.athletes ?? []).map((a: any) => {
        const text = (label: string) => String(a.stats?.[t.labels?.indexOf(label)] ?? "");
        return { player: a.athlete?.shortName ?? a.athlete?.displayName ?? "?", text, num: (label: string) => Number(text(label)) || 0 };
      }),
    );

// The one with the most, or nobody while everyone is at zero.
export const most = <T>(list: T[], value: (x: T) => number): T | undefined => {
  const best = list.reduce<T | undefined>((a, b) => (a === undefined || value(b) > value(a) ? b : a), undefined);
  return best !== undefined && value(best) > 0 ? best : undefined;
};

// "2 G, 1 A", without the ones at zero.
export const counts = (list: [number, string][]) =>
  list
    .filter(([n]) => n > 0)
    .map(([n, unit]) => `${n} ${unit}`)
    .join(", ");
