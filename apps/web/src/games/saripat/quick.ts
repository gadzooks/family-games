import { currentPlayer, type SariAction, type SariMove, type SariView } from "@fg/game-saripat";

/**
 * Quick play: the move to make for `me` without asking, if there's one. Rolling when it's
 * your roll, and moving when there's only one move you could make. With a choice, the
 * player chooses.
 */
export function quickMove(view: SariView, me: string, moves: SariMove[]): SariAction | null {
  if (view.phase === "over" || currentPlayer(view) !== me) return null;
  if (view.phase === "roll") return { type: "roll" };
  const [only] = moves;
  if (moves.length !== 1 || !only) return null;
  return { type: "move", owner: only.owner, token: only.token, die: only.die };
}
