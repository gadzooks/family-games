import type { PublicPlayer } from "@fg/protocol";

/**
 * How a board names players. `nameOf` says "You" for our own seat, except when viewing
 * someone else's screen, where "You" would be confusing; `realName` always gives the name.
 */
export function namesFor(players: readonly PublicPlayer[], me: string, readOnly: boolean) {
  const realName = (id: string) => players.find((p) => p.id === id)?.name ?? "?";
  const nameOf = (id: string) => (id === me && !readOnly ? "You" : realName(id));
  return { nameOf, realName };
}
