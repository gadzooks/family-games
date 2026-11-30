import { COLORS, type Color, type QwixxState, scoreSheet } from "@fg/game-qwixx";

/** Something worth celebrating (or groaning about) between two snapshots. */
export type GameEvent =
  | { type: "lock"; color: Color; players: string[] }
  | { type: "penalty"; player: string }
  | { type: "win"; winners: string[] };

export function winnersOf(state: QwixxState): string[] {
  const totals = state.seats.map((id) => {
    const sheet = state.sheets[id];
    return { id, total: sheet ? scoreSheet(sheet).total : 0 };
  });
  const best = Math.max(...totals.map((t) => t.total));
  return totals.filter((t) => t.total === best).map((t) => t.id);
}

/** Purely cosmetic: derived on each device from the server's snapshots. */
export function gameEvents(prev: QwixxState, next: QwixxState): GameEvent[] {
  const events: GameEvent[] = [];
  for (const color of COLORS) {
    if (!next.lockedRows.includes(color) || prev.lockedRows.includes(color)) continue;
    const players = next.seats.filter((id) => next.sheets[id]?.locks[color]);
    events.push({ type: "lock", color, players });
  }
  for (const player of next.seats) {
    const before = prev.sheets[player]?.penalties;
    const after = next.sheets[player]?.penalties ?? 0;
    if (before !== undefined && after > before) events.push({ type: "penalty", player });
  }
  if (next.phase === "over" && prev.phase !== "over") {
    events.push({ type: "win", winners: winnersOf(next) });
  }
  return events;
}
