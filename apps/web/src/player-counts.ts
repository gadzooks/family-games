// How many players a game takes, for the lobby and home page. Most games take any count
// from minPlayers to maxPlayers; a game with `playerCounts` (Connect 5: not 5) takes only
// those. The server checks the same thing when the game starts.

interface Counts {
  minPlayers: number;
  maxPlayers: number;
  playerCounts?: readonly number[];
}

/** Every table size the game can be played with, smallest first. */
export function allowedCounts(def: Counts): number[] {
  if (def.playerCounts) return [...def.playerCounts].sort((a, b) => a - b);
  return Array.from({ length: def.maxPlayers - def.minPlayers + 1 }, (_, i) => def.minPlayers + i);
}

/** Can `n` people play it? */
export const countFits = (def: Counts, n: number): boolean => allowedCounts(def).includes(n);

/** "4", "2–5", or "2–4 or 6": runs of counts joined up. */
export function countLabel(def: Counts): string {
  const runs: [number, number][] = [];
  for (const n of allowedCounts(def)) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  const parts = runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`));
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} or ${parts.at(-1)}` : `${parts[0]}`;
}
