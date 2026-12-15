// "Save my scores": a guest can make a profile (or sign in) from inside a room, at any time,
// even mid-game. The phone then reconnects, and the server turns the same seat into the
// signed-in player, so the game being played counts too.

import { useEffect, useState } from "react";
import { WhoIsPlaying } from "../../components/who-is-playing";
import { fetchMe } from "../../net/accounts";
import { savedMe } from "../../storage";
import { useRoom } from "../../store/room";

export function SaveScores({ name }: { name: string }) {
  const rejoin = useRoom((s) => s.rejoin);
  const [signedIn, setSignedIn] = useState(() => savedMe() !== null);
  const [open, setOpen] = useState(false);
  // The sign-in kept on this phone may be gone on the server (an admin PIN reset): check.
  useEffect(() => {
    if (savedMe()) fetchMe().then((me) => setSignedIn(me !== null));
  }, []);
  if (signedIn) return null;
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
            setSignedIn(true);
            rejoin();
          }}
        />
      )}
    </div>
  );
}
