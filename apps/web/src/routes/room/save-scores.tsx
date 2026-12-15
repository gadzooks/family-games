// "Save my scores": a guest can make a profile (or sign in) from inside a room, at any time,
// even mid-game. The phone then reconnects, and the server turns the same seat into the
// signed-in player, so the game being played counts too.

import type { StateMessage } from "@fg/protocol";
import { useState } from "react";
import { WhoIsPlaying } from "../../components/who-is-playing";
import { useRoom } from "../../store/room";

export function SaveScores({ state, me, name }: { state: StateMessage; me: string; name: string }) {
  const rejoin = useRoom((s) => s.rejoin);
  const [open, setOpen] = useState(false);
  // The server says whether this seat counts (`signedIn`), not the phone's own record of a
  // sign-in, which can be stale (an admin PIN reset) or not take (already seated elsewhere).
  const mine = [...state.room.players, ...state.room.spectators].find((p) => p.id === me);
  if (!mine || mine.signedIn) return null;
  return (
    <div className="-mt-4 text-sm text-ink/50">
      Playing as a guest.{" "}
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="font-semibold text-ink/70 underline underline-offset-4"
      >
        Save my scores
      </button>
      {open && (
        <WhoIsPlaying
          name={name}
          adding
          onClose={() => setOpen(false)}
          onDone={() => {
            setOpen(false);
            rejoin();
          }}
        />
      )}
    </div>
  );
}
